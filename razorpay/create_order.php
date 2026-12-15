<?php
session_start();
header('Content-Type: application/json; charset=utf-8');
require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../config/razorpay.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['error' => 'Method not allowed']);
    exit;
}

try {
    $cfg = rzp_get_config();
    if (!$cfg['configured']) {
        http_response_code(503);
        echo json_encode(['error' => 'Razorpay Test Mode keys are not configured.']);
        exit;
    }

    $userId = isset($_SESSION['uid']) ? (int)$_SESSION['uid'] : 0;
    if ($userId <= 0) {
        http_response_code(401);
        echo json_encode(['error' => 'Please sign in before checkout.']);
        exit;
    }

    // Recompute authoritative total from MySQL products & cart tables
    $stmt = mysqli_prepare($con, 'SELECT p.product_id, p.product_price, c.qty FROM cart c JOIN products p ON p.product_id = c.p_id WHERE c.user_id = ?');
    mysqli_stmt_bind_param($stmt, 'i', $userId);
    mysqli_stmt_execute($stmt);
    $res = mysqli_stmt_get_result($stmt);

    $subtotal = 0;
    $prodCount = 0;
    while ($row = mysqli_fetch_assoc($res)) {
        $subtotal += ((int)$row['product_price']) * ((int)$row['qty']);
        $prodCount += (int)$row['qty'];
    }
    if ($prodCount === 0 || $subtotal <= 0) {
        http_response_code(400);
        echo json_encode(['error' => 'Your cart is empty.']);
        exit;
    }

    $tax = (int)round($subtotal * 0.05);
    $delivery = $subtotal >= 1999 ? 0 : 99;
    $total = $subtotal + $tax + $delivery;
    $amountPaise = $total * 100;

    $input = json_decode(file_get_contents('php://input'), true) ?: [];
    $fName = trim($input['name'] ?? '');
    $email = trim($input['email'] ?? '');
    $address = trim($input['address'] ?? '');
    $city = trim($input['city'] ?? '');
    $state = trim($input['state'] ?? '');
    $zip = (int)($input['zip'] ?? 0);

    // Create order in Razorpay
    $rzpOrder = rzp_api_request('POST', '/v1/orders', [
        'amount' => $amountPaise,
        'currency' => 'INR',
        'receipt' => 'ORD-' . $userId . '-' . time(),
    ]);

    // Insert pending order (NEVER store sensitive card numbers/CVV)
    $ins = mysqli_prepare(
        $con,
        "INSERT INTO orders_info (user_id, f_name, email, address, city, state, zip, cardname, cardnumber, expdate, prod_count, total_amt, cvv, order_status, razorpay_order_id) VALUES (?, ?, ?, ?, ?, ?, ?, 'RAZORPAY', 'N/A', 'N/A', ?, ?, 0, 'PENDING', ?)"
    );
    mysqli_stmt_bind_param($ins, 'isssssiids', $userId, $fName, $email, $address, $city, $state, $zip, $prodCount, $total, $rzpOrder['id']);
    mysqli_stmt_execute($ins);
    $orderId = mysqli_insert_id($con);

    // Record initial PENDING payment row
    $pIns = mysqli_prepare(
        $con,
        "INSERT INTO payments (order_id, user_id, razorpay_order_id, transaction_amount, payment_status) VALUES (?, ?, ?, ?, 'PENDING')"
    );
    mysqli_stmt_bind_param($pIns, 'iisd', $orderId, $userId, $rzpOrder['id'], $total);
    mysqli_stmt_execute($pIns);

    echo json_encode([
        'order_id' => $orderId,
        'razorpay_order_id' => $rzpOrder['id'],
        'amount' => $rzpOrder['amount'],
        'currency' => $rzpOrder['currency'],
        'key_id' => $cfg['key_id'],
        'summary' => [
            'subtotal' => $subtotal,
            'tax' => $tax,
            'delivery_charge' => $delivery,
            'total' => $total,
        ],
    ]);
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage()]);
}

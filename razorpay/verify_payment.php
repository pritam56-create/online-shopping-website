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
    $input = json_decode(file_get_contents('php://input'), true) ?: [];
    $orderId = (int)($input['order_id'] ?? 0);
    $rzpOrderId = trim($input['razorpay_order_id'] ?? '');
    $rzpPaymentId = trim($input['razorpay_payment_id'] ?? '');
    $rzpSignature = trim($input['razorpay_signature'] ?? '');

    if (!$rzpOrderId || !$rzpPaymentId || !$rzpSignature) {
        http_response_code(400);
        echo json_encode(['error' => 'Missing Razorpay verification fields.']);
        exit;
    }

    // Idempotency check
    $dup = mysqli_prepare($con, "SELECT payment_id, order_id, payment_status FROM payments WHERE razorpay_payment_id = ? LIMIT 1");
    mysqli_stmt_bind_param($dup, 's', $rzpPaymentId);
    mysqli_stmt_execute($dup);
    $dupRow = mysqli_fetch_assoc(mysqli_stmt_get_result($dup));
    if ($dupRow && $dupRow['payment_status'] === 'SUCCESS') {
        echo json_encode(['verified' => true, 'duplicate' => true, 'payment_id' => $dupRow['payment_id'], 'order_id' => $dupRow['order_id']]);
        exit;
    }

    if (!rzp_verify_signature($rzpOrderId, $rzpPaymentId, $rzpSignature, $cfg['key_secret'])) {
        $fail = mysqli_prepare($con, "UPDATE payments SET payment_status='FAILED', razorpay_payment_id=?, razorpay_signature=?, failure_reason='Signature verification failed' WHERE razorpay_order_id=?");
        mysqli_stmt_bind_param($fail, 'sss', $rzpPaymentId, $rzpSignature, $rzpOrderId);
        mysqli_stmt_execute($fail);
        http_response_code(400);
        echo json_encode(['verified' => false, 'error' => 'Signature verification failed.']);
        exit;
    }

    // Double-check live payment status & amount via Razorpay API
    $rzpPayment = rzp_api_request('GET', '/v1/payments/' . urlencode($rzpPaymentId));
    $method = $rzpPayment['method'] ?? 'unknown';
    $status = in_array(strtolower($rzpPayment['status'] ?? ''), ['captured', 'authorized'], true) ? 'SUCCESS' : 'FAILED';
    $amountInr = isset($rzpPayment['amount']) ? ((float)$rzpPayment['amount']) / 100 : 0;

    mysqli_begin_transaction($con);
    $updPay = mysqli_prepare(
        $con,
        "UPDATE payments SET razorpay_payment_id=?, razorpay_signature=?, payment_method=?, transaction_amount=?, payment_status=?, payment_date=NOW() WHERE razorpay_order_id=?"
    );
    mysqli_stmt_bind_param($updPay, 'sssdss', $rzpPaymentId, $rzpSignature, $method, $amountInr, $status, $rzpOrderId);
    mysqli_stmt_execute($updPay);

    if ($status === 'SUCCESS') {
        $updOrd = mysqli_prepare($con, "UPDATE orders_info SET order_status='CONFIRMED' WHERE razorpay_order_id=?");
        mysqli_stmt_bind_param($updOrd, 's', $rzpOrderId);
        mysqli_stmt_execute($updOrd);

        if (isset($_SESSION['uid'])) {
            $uid = (int)$_SESSION['uid'];
            $clr = mysqli_prepare($con, "DELETE FROM cart WHERE user_id=?");
            mysqli_stmt_bind_param($clr, 'i', $uid);
            mysqli_stmt_execute($clr);
        }
    }
    mysqli_commit($con);

    echo json_encode([
        'verified' => $status === 'SUCCESS',
        'order_id' => $orderId,
        'razorpay_payment_id' => $rzpPaymentId,
        'payment_method' => $method,
        'amount' => $amountInr,
        'payment_status' => $status,
    ]);
} catch (Exception $e) {
    mysqli_rollback($con);
    http_response_code(500);
    echo json_encode(['error' => $e->getMessage()]);
}

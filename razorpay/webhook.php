<?php
header('Content-Type: application/json; charset=utf-8');
require_once __DIR__ . '/../db.php';
require_once __DIR__ . '/../config/razorpay.php';

$cfg = rzp_get_config();
if (!$cfg['webhook_secret']) {
    http_response_code(503);
    echo json_encode(['error' => 'RAZORPAY_WEBHOOK_SECRET not configured.']);
    exit;
}

$rawBody = file_get_contents('php://input');
$sig = $_SERVER['HTTP_X_RAZORPAY_SIGNATURE'] ?? '';
$expected = hash_hmac('sha256', $rawBody, $cfg['webhook_secret']);

if (!$sig || !hash_equals($expected, $sig)) {
    http_response_code(400);
    echo json_encode(['error' => 'Invalid webhook signature.']);
    exit;
}

$data = json_decode($rawBody, true);
$event = $data['event'] ?? '';
$entity = $data['payload']['payment']['entity'] ?? [];
$rzpPaymentId = $entity['id'] ?? '';
$rzpOrderId = $entity['order_id'] ?? '';
$method = $entity['method'] ?? 'unknown';

if ($event === 'payment.captured' && $rzpOrderId) {
    $stmt = mysqli_prepare($con, "UPDATE payments SET razorpay_payment_id=?, payment_method=?, payment_status='SUCCESS', payment_date=NOW() WHERE razorpay_order_id=?");
    mysqli_stmt_bind_param($stmt, 'sss', $rzpPaymentId, $method, $rzpOrderId);
    mysqli_stmt_execute($stmt);

    $ord = mysqli_prepare($con, "UPDATE orders_info SET order_status='CONFIRMED' WHERE razorpay_order_id=?");
    mysqli_stmt_bind_param($ord, 's', $rzpOrderId);
    mysqli_stmt_execute($ord);
} elseif ($event === 'payment.failed' && $rzpOrderId) {
    $reason = $entity['error_description'] ?? 'Payment failed';
    $stmt = mysqli_prepare($con, "UPDATE payments SET payment_status='FAILED', failure_reason=? WHERE razorpay_order_id=? AND payment_status!='SUCCESS'");
    mysqli_stmt_bind_param($stmt, 'ss', $reason, $rzpOrderId);
    mysqli_stmt_execute($stmt);
} elseif ($event === 'refund.processed' && $rzpPaymentId) {
    $stmt = mysqli_prepare($con, "UPDATE payments SET payment_status='REFUNDED' WHERE razorpay_payment_id=?");
    mysqli_stmt_bind_param($stmt, 's', $rzpPaymentId);
    mysqli_stmt_execute($stmt);
}

echo json_encode(['received' => true, 'event' => $event]);

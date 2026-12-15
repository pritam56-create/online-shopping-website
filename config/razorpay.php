<?php
// Loads Razorpay credentials securely from environment variables (or .env file).
// NEVER expose RAZORPAY_KEY_SECRET on the frontend.

function rzp_load_env($path) {
    if (!file_exists($path)) return;
    $lines = file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    foreach ($lines as $line) {
        $line = trim($line);
        if ($line === '' || strpos($line, '#') === 0) continue;
        $pos = strpos($line, '=');
        if ($pos === false) continue;
        $k = trim(substr($line, 0, $pos));
        $v = trim(substr($line, $pos + 1));
        $v = trim($v, "\"'");
        if (getenv($k) === false) {
            putenv("$k=$v");
        }
    }
}

rzp_load_env(__DIR__ . '/../.env');

function rzp_get_config() {
    $keyId = trim(getenv('RAZORPAY_KEY_ID') ?: '');
    $keySecret = trim(getenv('RAZORPAY_KEY_SECRET') ?: '');
    $webhookSecret = trim(getenv('RAZORPAY_WEBHOOK_SECRET') ?: '');
    $configured = $keyId !== '' && $keySecret !== ''
        && strpos($keyId, 'your_key_id') === false
        && strpos($keySecret, 'your_razorpay_test_secret') === false;
    return [
        'key_id' => $keyId,
        'key_secret' => $keySecret,
        'webhook_secret' => $webhookSecret,
        'configured' => $configured,
    ];
}

function rzp_api_request($method, $endpoint, $payload = null) {
    $cfg = rzp_get_config();
    if (!$cfg['configured']) {
        throw new Exception('Razorpay Test API credentials are not configured.');
    }
    $ch = curl_init('https://api.razorpay.com' . $endpoint);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_USERPWD, $cfg['key_id'] . ':' . $cfg['key_secret']);
    curl_setopt($ch, CURLOPT_TIMEOUT, 15);
    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
    curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json']);
    if ($payload !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($payload));
    }
    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);

    if ($err) {
        throw new Exception('Razorpay cURL error: ' . $err);
    }
    $data = json_decode($response, true);
    if ($httpCode < 200 || $httpCode >= 300) {
        $msg = $data['error']['description'] ?? ('Razorpay API error (' . $httpCode . ')');
        throw new Exception($msg);
    }
    return $data;
}

function rzp_verify_signature($razorpayOrderId, $razorpayPaymentId, $signature, $secret) {
    if (!$razorpayOrderId || !$razorpayPaymentId || !$signature || !$secret) return false;
    $expected = hash_hmac('sha256', $razorpayOrderId . '|' . $razorpayPaymentId, $secret);
    return hash_equals($expected, $signature);
}

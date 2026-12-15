<?php
session_start();
include("./includes/db.php");

$statusFilter = isset($_GET['status']) ? strtoupper(trim($_GET['status'])) : 'ALL';
$dateFilter = isset($_GET['date']) ? trim($_GET['date']) : '';

$where = [];
$params = [];
$types = '';
if ($statusFilter !== 'ALL' && in_array($statusFilter, ['PENDING','SUCCESS','FAILED','CANCELLED','REFUNDED'], true)) {
    $where[] = "p.payment_status = ?";
    $params[] = $statusFilter;
    $types .= 's';
}
if ($dateFilter !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateFilter)) {
    $where[] = "DATE(p.created_at) = ?";
    $params[] = $dateFilter;
    $types .= 's';
}

$sql = "SELECT p.payment_id, p.order_id, p.user_id, p.razorpay_order_id, p.razorpay_payment_id, p.payment_method, p.transaction_amount, p.payment_status, p.failure_reason, p.payment_date, p.created_at, o.f_name, o.email
        FROM payments p
        LEFT JOIN orders_info o ON o.order_id = p.order_id";
if ($where) {
    $sql .= " WHERE " . implode(" AND ", $where);
}
$sql .= " ORDER BY p.created_at DESC";

$stmt = mysqli_prepare($con, $sql);
if ($params) {
    mysqli_stmt_bind_param($stmt, $types, ...$params);
}
mysqli_stmt_execute($stmt);
$result = mysqli_stmt_get_result($stmt);

include "sidenav.php";
include "topheader.php";
?>
<div class="content">
  <div class="container-fluid">
    <div class="col-md-12">
      <div class="card">
        <div class="card-header card-header-primary">
          <h4 class="card-title">Razorpay Payment Transactions</h4>
          <p class="card-category">Sensitive card numbers, CVVs, and UPI PINs are never stored or displayed.</p>
        </div>
        <div class="card-body">
          <form method="GET" class="form-inline" style="margin-bottom:16px; gap:10px;">
            <select name="status" class="form-control">
              <?php foreach (['ALL','SUCCESS','PENDING','FAILED','CANCELLED','REFUNDED'] as $st): ?>
                <option value="<?php echo $st; ?>" <?php echo $statusFilter === $st ? 'selected' : ''; ?>><?php echo $st; ?></option>
              <?php endforeach; ?>
            </select>
            <input type="date" name="date" class="form-control" value="<?php echo htmlspecialchars($dateFilter); ?>">
            <button type="submit" class="btn btn-primary btn-sm">Filter</button>
            <a href="payments.php" class="btn btn-default btn-sm">Reset</a>
          </form>
          <div class="table-responsive">
            <table class="table table-hover">
              <thead class="text-primary">
                <tr>
                  <th>Payment ID</th>
                  <th>Order ID</th>
                  <th>Customer</th>
                  <th>Razorpay Payment ID</th>
                  <th>Method</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                <?php while ($row = mysqli_fetch_assoc($result)): ?>
                  <tr>
                    <td>#<?php echo (int)$row['payment_id']; ?></td>
                    <td>#<?php echo (int)$row['order_id']; ?></td>
                    <td><?php echo htmlspecialchars($row['f_name'] ?? 'Guest'); ?><br><small><?php echo htmlspecialchars($row['email'] ?? ''); ?></small></td>
                    <td><code><?php echo htmlspecialchars($row['razorpay_payment_id'] ?? '—'); ?></code></td>
                    <td><?php echo htmlspecialchars(strtoupper($row['payment_method'] ?? '—')); ?></td>
                    <td>&#8377;<?php echo number_format((float)$row['transaction_amount'], 2); ?></td>
                    <td><strong><?php echo htmlspecialchars($row['payment_status']); ?></strong></td>
                    <td><?php echo htmlspecialchars($row['payment_date'] ?? $row['created_at']); ?></td>
                  </tr>
                <?php endwhile; ?>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>
<?php include "footer.php"; ?>

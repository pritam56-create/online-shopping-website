-- ============================================================
-- Razorpay Payment Module Migration
-- Creates the dedicated `payments` table with idempotency
-- constraints and adds payment/order status columns to `orders_info`.
-- ============================================================

-- Ensure `orders_info` tracks order status and total metadata
ALTER TABLE `orders_info`
  ADD COLUMN IF NOT EXISTS `order_status` VARCHAR(30) NOT NULL DEFAULT 'PENDING' AFTER `cvv`,
  ADD COLUMN IF NOT EXISTS `razorpay_order_id` VARCHAR(100) DEFAULT NULL AFTER `order_status`,
  ADD COLUMN IF NOT EXISTS `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER `razorpay_order_id`,
  ADD COLUMN IF NOT EXISTS `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER `created_at`;

-- Dedicated Payments table
CREATE TABLE IF NOT EXISTS `payments` (
  `payment_id` INT(11) NOT NULL AUTO_INCREMENT,
  `order_id` INT(10) NOT NULL,
  `user_id` INT(10) NOT NULL,
  `razorpay_order_id` VARCHAR(100) NOT NULL,
  `razorpay_payment_id` VARCHAR(100) DEFAULT NULL,
  `razorpay_signature` VARCHAR(255) DEFAULT NULL,
  `payment_method` VARCHAR(50) DEFAULT NULL,
  `transaction_amount` DECIMAL(12,2) NOT NULL,
  `payment_status` ENUM('PENDING','SUCCESS','FAILED','CANCELLED','REFUNDED') NOT NULL DEFAULT 'PENDING',
  `failure_reason` VARCHAR(255) DEFAULT NULL,
  `payment_date` DATETIME DEFAULT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`payment_id`),
  UNIQUE KEY `uniq_razorpay_payment_id` (`razorpay_payment_id`),
  KEY `idx_payments_order_id` (`order_id`),
  KEY `idx_payments_user_id` (`user_id`),
  KEY `idx_payments_rzp_order_id` (`razorpay_order_id`),
  KEY `idx_payments_status` (`payment_status`),
  KEY `idx_payments_created_at` (`created_at`),
  CONSTRAINT `fk_payments_order` FOREIGN KEY (`order_id`) REFERENCES `orders_info` (`order_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_payments_user` FOREIGN KEY (`user_id`) REFERENCES `user_info` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

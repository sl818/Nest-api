-- Nest台账 · MySQL 建表脚本（也可通过 install/index.php 安装向导自动建表）
-- 字符集 utf8mb4；请先在宝塔中创建数据库并选中后再导入。

CREATE TABLE IF NOT EXISTS `users` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `username` VARCHAR(64) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `created_at` VARCHAR(40) NOT NULL,
  `last_login_at` VARCHAR(40) NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_users_username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `records` (
  `id` VARCHAR(80) NOT NULL,
  `category` VARCHAR(16) NOT NULL,
  `name` VARCHAR(50) NOT NULL,
  `models` TEXT NOT NULL,
  `endpoint` VARCHAR(400) NOT NULL DEFAULT '',
  `site` VARCHAR(400) NOT NULL DEFAULT '',
  `api_key_enc` TEXT NULL,
  `api_key_mask` VARCHAR(64) NOT NULL DEFAULT '',
  `billing` VARCHAR(16) NOT NULL DEFAULT 'monthly',
  `price` DECIMAL(12,2) NULL,
  `currency` VARCHAR(8) NOT NULL DEFAULT 'CNY',
  `pinned` TINYINT(1) NOT NULL DEFAULT 0,
  `quota_balance` DECIMAL(14,4) NULL,
  `quota_note` VARCHAR(80) NOT NULL DEFAULT '',
  `quota_unit` VARCHAR(16) NOT NULL DEFAULT 'CNY',
  `quota_base` DECIMAL(14,4) NULL,
  `quota_updated_at` VARCHAR(40) NULL,
  `usage_type` VARCHAR(16) NOT NULL DEFAULT '',
  `usage_param_a` VARCHAR(80) NOT NULL DEFAULT '',
  `usage_param_b` VARCHAR(80) NOT NULL DEFAULT '',
  `usage_updated_at` VARCHAR(40) NULL,
  `usage_win5_pct` DECIMAL(5,2) NULL,
  `usage_week_pct` DECIMAL(5,2) NULL,
  `usage_unit` VARCHAR(16) NOT NULL DEFAULT '',
  `usage_unit_label` VARCHAR(16) NOT NULL DEFAULT '',
  `usage_total` DECIMAL(14,4) NULL,
  `usage_used` DECIMAL(14,4) NULL,
  `usage_reset_cycle` VARCHAR(16) NOT NULL DEFAULT '',
  `addon_balance` DECIMAL(14,4) NULL,
  `usage_balance` DECIMAL(14,4) NULL,
  `source_group` VARCHAR(16) NOT NULL DEFAULT '',
  `favicon_url` VARCHAR(400) NOT NULL DEFAULT '',
  `protocol` VARCHAR(16) NOT NULL DEFAULT '',
  `models_fetched_at` VARCHAR(40) NULL,
  `official_service` VARCHAR(64) NOT NULL DEFAULT '',
  `official_plan` VARCHAR(64) NOT NULL DEFAULT '',
  `recharges` TEXT,
  `tags` TEXT,
  `probe_status` VARCHAR(8) NOT NULL DEFAULT '',
  `probe_http` SMALLINT NULL,
  `probe_latency_ms` INT NULL,
  `probe_protocol` VARCHAR(16) NOT NULL DEFAULT '',
  `probe_models` INT NULL,
  `probe_message` VARCHAR(200) NOT NULL DEFAULT '',
  `probe_tested_at` VARCHAR(40) NULL,
  `next_date` VARCHAR(40) NULL,
  `status` VARCHAR(16) NOT NULL DEFAULT 'testing',
  `note` VARCHAR(200) NOT NULL DEFAULT '',
  `sample` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` VARCHAR(40) NOT NULL,
  `updated_at` VARCHAR(40) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_records_updated` (`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `probe_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `record_id` VARCHAR(80) NOT NULL,
  `tested_at` VARCHAR(40) NOT NULL,
  `ok` TINYINT(1) NOT NULL DEFAULT 0,
  `http_status` SMALLINT NULL,
  `latency_ms` INT NULL,
  `protocol` VARCHAR(16) NOT NULL DEFAULT '',
  `model_count` INT NULL,
  `message` VARCHAR(200) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  KEY `idx_probe_logs_record_time` (`record_id`, `tested_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `app_state` (
  `k` VARCHAR(64) NOT NULL,
  `v` TEXT NULL,
  PRIMARY KEY (`k`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `login_attempts` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `ip` VARCHAR(64) NOT NULL,
  `username` VARCHAR(64) NOT NULL DEFAULT '',
  `attempted_at` INT UNSIGNED NOT NULL,
  `success` TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (`id`),
  KEY `idx_attempts_ip_time` (`ip`, `attempted_at`),
  KEY `idx_login_attempts_user_time` (`username`, `attempted_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `audit_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `created_at` VARCHAR(40) NOT NULL,
  `ip` VARCHAR(64) NOT NULL DEFAULT '',
  `event` VARCHAR(40) NOT NULL,
  `detail` VARCHAR(255) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  KEY `idx_audit_logs_time` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `notify_dedupe` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `record_id` VARCHAR(80) NOT NULL,
  `level` VARCHAR(4) NOT NULL,
  `due_date` VARCHAR(10) NOT NULL,
  `channel` VARCHAR(16) NOT NULL,
  `sent_at` VARCHAR(40) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_notify_dedupe` (`record_id`, `level`, `due_date`, `channel`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `notify_logs` (
  `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `created_at` VARCHAR(40) NOT NULL,
  `channel` VARCHAR(16) NOT NULL,
  `record_id` VARCHAR(80) NOT NULL DEFAULT '',
  `record_name` VARCHAR(200) NOT NULL DEFAULT '',
  `level` VARCHAR(4) NOT NULL DEFAULT '',
  `due_date` VARCHAR(10) NOT NULL DEFAULT '',
  `kind` VARCHAR(12) NOT NULL DEFAULT 'remind',
  `ok` TINYINT(1) NOT NULL DEFAULT 0,
  `status_code` SMALLINT NULL,
  `message` VARCHAR(300) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  KEY `idx_notify_logs_time` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `notify_locks` (
  `name` VARCHAR(32) NOT NULL,
  `owner` VARCHAR(64) NOT NULL DEFAULT '',
  `locked_at` VARCHAR(40) NOT NULL,
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

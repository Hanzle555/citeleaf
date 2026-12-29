CREATE TABLE `client_quota` (
	`bucket` text NOT NULL,
	`ip` text NOT NULL,
	`day` text NOT NULL,
	`used` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY (`bucket`, `ip`, `day`)
);

CREATE TABLE "kiosk_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"site_id" uuid,
	"name" varchar(255) NOT NULL,
	"device_code" varchar(100) NOT NULL,
	"token_hash" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_sync_at" timestamp,
	"revoked_at" timestamp,
	"created_by" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "kiosk_devices_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "kiosk_devices_org_code_unique" UNIQUE("organization_id","device_code")
);
--> statement-breakpoint
CREATE TABLE "leave_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"leave_type_id" uuid NOT NULL,
	"leave_request_id" uuid,
	"year" integer NOT NULL,
	"transaction_type" varchar(50) NOT NULL,
	"days_delta" numeric(8, 2) NOT NULL,
	"balance_snapshot" jsonb NOT NULL,
	"reason" text,
	"performed_by" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "employees" DROP CONSTRAINT "employees_employee_code_unique";--> statement-breakpoint
ALTER TABLE "employees" DROP CONSTRAINT "employees_government_id_unique";--> statement-breakpoint
ALTER TABLE "system_settings" DROP CONSTRAINT "system_settings_key_unique";--> statement-breakpoint
ALTER TABLE "attendance_logs" DROP CONSTRAINT "attendance_logs_employee_id_employees_id_fk";
--> statement-breakpoint
ALTER TABLE "payroll_items" DROP CONSTRAINT "payroll_items_employee_id_employees_id_fk";
--> statement-breakpoint
ALTER TABLE "payroll_items" DROP CONSTRAINT "payroll_items_salary_setting_id_salary_settings_id_fk";
--> statement-breakpoint
ALTER TABLE "payslips" DROP CONSTRAINT "payslips_employee_id_employees_id_fk";
--> statement-breakpoint
ALTER TABLE "salary_settings" DROP CONSTRAINT "salary_settings_employee_id_employees_id_fk";
--> statement-breakpoint
ALTER TABLE "payroll_items" ALTER COLUMN "basic_salary" SET DATA TYPE numeric(18, 4);--> statement-breakpoint
ALTER TABLE "payroll_items" ALTER COLUMN "overtime_amount" SET DATA TYPE numeric(18, 4);--> statement-breakpoint
ALTER TABLE "payroll_items" ALTER COLUMN "overtime_amount" SET DEFAULT '0';--> statement-breakpoint
ALTER TABLE "payroll_items" ALTER COLUMN "allowance_amount" SET DATA TYPE numeric(18, 4);--> statement-breakpoint
ALTER TABLE "payroll_items" ALTER COLUMN "allowance_amount" SET DEFAULT '0';--> statement-breakpoint
ALTER TABLE "payroll_items" ALTER COLUMN "deduction_amount" SET DATA TYPE numeric(18, 4);--> statement-breakpoint
ALTER TABLE "payroll_items" ALTER COLUMN "deduction_amount" SET DEFAULT '0';--> statement-breakpoint
ALTER TABLE "payroll_items" ALTER COLUMN "unpaid_absence_amount" SET DATA TYPE numeric(18, 4);--> statement-breakpoint
ALTER TABLE "payroll_items" ALTER COLUMN "unpaid_absence_amount" SET DEFAULT '0';--> statement-breakpoint
ALTER TABLE "payroll_items" ALTER COLUMN "gross_pay" SET DATA TYPE numeric(18, 4);--> statement-breakpoint
ALTER TABLE "payroll_items" ALTER COLUMN "gross_pay" SET DEFAULT '0';--> statement-breakpoint
ALTER TABLE "payroll_items" ALTER COLUMN "net_pay" SET DATA TYPE numeric(18, 4);--> statement-breakpoint
ALTER TABLE "payroll_items" ALTER COLUMN "net_pay" SET DEFAULT '0';--> statement-breakpoint
ALTER TABLE "payroll_runs" ALTER COLUMN "gross_total" SET DATA TYPE numeric(18, 4);--> statement-breakpoint
ALTER TABLE "payroll_runs" ALTER COLUMN "gross_total" SET DEFAULT '0';--> statement-breakpoint
ALTER TABLE "payroll_runs" ALTER COLUMN "deduction_total" SET DATA TYPE numeric(18, 4);--> statement-breakpoint
ALTER TABLE "payroll_runs" ALTER COLUMN "deduction_total" SET DEFAULT '0';--> statement-breakpoint
ALTER TABLE "payroll_runs" ALTER COLUMN "net_total" SET DATA TYPE numeric(18, 4);--> statement-breakpoint
ALTER TABLE "payroll_runs" ALTER COLUMN "net_total" SET DEFAULT '0';--> statement-breakpoint
ALTER TABLE "payslips" ALTER COLUMN "gross_pay" SET DATA TYPE numeric(18, 4);--> statement-breakpoint
ALTER TABLE "payslips" ALTER COLUMN "total_deductions" SET DATA TYPE numeric(18, 4);--> statement-breakpoint
ALTER TABLE "payslips" ALTER COLUMN "net_pay" SET DATA TYPE numeric(18, 4);--> statement-breakpoint
ALTER TABLE "salary_settings" ALTER COLUMN "basic_salary" SET DATA TYPE numeric(18, 4);--> statement-breakpoint
ALTER TABLE "salary_settings" ALTER COLUMN "overtime_rate" SET DATA TYPE numeric(18, 4);--> statement-breakpoint
ALTER TABLE "salary_settings" ALTER COLUMN "overtime_rate" SET DEFAULT '0';--> statement-breakpoint
ALTER TABLE "face_profiles" ADD COLUMN "model_version" varchar(100) DEFAULT 'vladmandic-face-api-1.7.15' NOT NULL;--> statement-breakpoint
ALTER TABLE "leave_balances" ADD COLUMN "carried_forward_days" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "kiosk_devices" ADD CONSTRAINT "kiosk_devices_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_devices" ADD CONSTRAINT "kiosk_devices_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiosk_devices" ADD CONSTRAINT "kiosk_devices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_transactions" ADD CONSTRAINT "leave_transactions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_transactions" ADD CONSTRAINT "leave_transactions_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_transactions" ADD CONSTRAINT "leave_transactions_leave_type_id_leave_types_id_fk" FOREIGN KEY ("leave_type_id") REFERENCES "public"."leave_types"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_transactions" ADD CONSTRAINT "leave_transactions_leave_request_id_leave_requests_id_fk" FOREIGN KEY ("leave_request_id") REFERENCES "public"."leave_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leave_transactions" ADD CONSTRAINT "leave_transactions_performed_by_users_id_fk" FOREIGN KEY ("performed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "kiosk_devices_org_idx" ON "kiosk_devices" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "leave_transactions_org_idx" ON "leave_transactions" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "leave_transactions_emp_idx" ON "leave_transactions" USING btree ("employee_id","year");--> statement-breakpoint
ALTER TABLE "attendance_logs" ADD CONSTRAINT "attendance_logs_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_salary_setting_id_salary_settings_id_fk" FOREIGN KEY ("salary_setting_id") REFERENCES "public"."salary_settings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "salary_settings" ADD CONSTRAINT "salary_settings_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attendance_logs_org_date_idx" ON "attendance_logs" USING btree ("organization_id","date");--> statement-breakpoint
CREATE INDEX "attendance_logs_org_created_idx" ON "attendance_logs" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "departments_org_name_active_unique" ON "departments" USING btree ("organization_id","name") WHERE "departments"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "employees_org_status_active_idx" ON "employees" USING btree ("organization_id","status","is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "employees_org_code_active_unique" ON "employees" USING btree ("organization_id","employee_code") WHERE "employees"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "employees_org_gov_id_active_unique" ON "employees" USING btree ("organization_id","government_id") WHERE "employees"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "face_profiles_org_active_idx" ON "face_profiles" USING btree ("organization_id","is_active");--> statement-breakpoint
ALTER TABLE "payroll_items" ADD CONSTRAINT "payroll_items_run_emp_unique" UNIQUE("payroll_run_id","employee_id");--> statement-breakpoint
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_run_emp_unique" UNIQUE("payroll_run_id","employee_id");--> statement-breakpoint
ALTER TABLE "system_settings" ADD CONSTRAINT "system_settings_org_key_unique" UNIQUE("organization_id","key");
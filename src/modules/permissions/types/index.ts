import { Permission } from "@/lib/rbac";
export type UserRole = "super_admin" | "admin" | "manager" | "viewer" | "employee";
export type PermissionAction = Permission;

export type Role = "super_admin" | "admin" | "affiliate" | "sales_agent" | "student";

export const roleLabels: Record<Role, string> = {
  super_admin: "Super Admin",
  admin: "Admin",
  affiliate: "Affiliate",
  sales_agent: "Sales Agent",
  student: "Student",
};

/**
 * The Super Admin shell's role. The name and email shown come from the signed-in session
 * (`superAdminIdentity`); these neutral values only fill in if the session copy is unavailable.
 */
export const currentUser = {
  name: "Super Admin",
  email: "",
  role: "super_admin" as Role,
};

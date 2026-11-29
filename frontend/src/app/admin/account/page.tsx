import { redirect } from "next/navigation";

export default function LegacyAdminAccountRedirect() {
  redirect("/admin/users");
}

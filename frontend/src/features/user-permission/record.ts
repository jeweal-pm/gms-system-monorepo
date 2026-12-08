import type { RecordSection } from "@/features/export-print/targets/setup";
import type { UserDetail } from "./api";

/**
 * export-print FE-EP-011: the saved user as record sections (Information, then the granted permissions per menu).
 * The password is never part of a user read, so it can't be printed.
 */
export function userSections(user: Pick<UserDetail, "name" | "username" | "isSuperAdmin" | "active" | "phone" | "hasPhone" | "locationIds" | "permissions">): RecordSection[] {
  const phone = user.hasPhone && user.phone && typeof user.phone === "object" && "e164" in user.phone ? String((user.phone as { e164?: unknown }).e164 ?? "") : "";
  const grants = new Map<string, string[]>();
  if (user.permissions !== "ALL") {
    for (const key of user.permissions) {
      const [menu = key, action = ""] = key.split(":");
      grants.set(menu, [...(grants.get(menu) ?? []), action]);
    }
  }
  return [
    {
      title: "Information",
      pairs: [
        ["Name", user.name],
        ["Username", user.username],
        ["Phone No.", phone],
        ["Locations", String(user.locationIds.length)],
        ["Super Admin", user.isSuperAdmin ? "Yes" : "No"],
        ["Active", user.active ? "Yes" : "No"],
      ],
    },
    {
      title: "Permissions",
      pairs: user.permissions === "ALL" ? [["All menus", "All actions"]] : [...grants].map(([menu, actions]) => [menu, actions.join(", ")] as const),
    },
  ];
}

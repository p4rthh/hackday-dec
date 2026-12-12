import type { Metadata } from "next";

import AuditDesk from "@/components/audit/AuditDesk";
import "./audit.css";

export const metadata: Metadata = { title: "Audit desk · GeoAudit" };

export default function AuditPage() {
  return <AuditDesk />;
}

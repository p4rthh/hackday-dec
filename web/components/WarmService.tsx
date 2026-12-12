"use client";

import { useEffect } from "react";

import { warmService } from "@/lib/api";

/** Wakes the audit service as soon as any page opens. */
export default function WarmService() {
  useEffect(() => void warmService(), []);
  return null;
}

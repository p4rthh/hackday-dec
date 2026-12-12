"use client";

import { useEffect, useState } from "react";

import { checkService, warmService, type Service } from "@/lib/api";

/** What the audit service can do, filled in once it has woken. */
export function useService(): Service {
  const [service, setService] = useState<Service>({ up: false, live: false });
  useEffect(() => {
    let current = true;
    warmService()
      .then(checkService)
      .then((next) => current && setService(next));
    return () => void (current = false);
  }, []);
  return service;
}

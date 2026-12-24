import { useEffect, useState } from "react";

/** Keeps the previous data while the next loads, so that the page doesn't jump. */
export function useJson<T>(url: string) {
  const [state, setState] = useState<{ url?: string; data?: T; failed?: boolean }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    fetch(url)
      .then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error(`${r.status}`))))
      .then(
        (data) => current && setState({ url, data }),
        () => current && setState({ url, failed: true }),
      );
    return () => {
      current = false;
    };
  }, [url, attempt]);
  return {
    data: state.data,
    failed: state.failed === true,
    loading: state.url !== url,
    retry: () => setAttempt(attempt + 1),
  };
}

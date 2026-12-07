"use client";

import { useEffect, useState, type ImgHTMLAttributes } from "react";
import { getSupabaseClient } from "../../lib/supabase/client";

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const referencePattern = new RegExp(`^kurd-love-post:(${uuid})/(${uuid})$`, "i");

export function adminPostMediaReference(bucket: string, path: string) {
  if (bucket !== "post-media" || path.split("/")[1] !== "restricted-posts") return null;
  const match = new RegExp(`^${uuid}/restricted-posts/(${uuid})/(${uuid})\\.jpg$`, "i").exec(path);
  return match ? `kurd-love-post:${match[1]}/${match[2]}` : "";
}

// Restricted moderation images stay in this mounted viewer, never in URL caches.
export default function AdminPostImage({ src, alt, ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  const reference = typeof src === "string" ? referencePattern.exec(src) : null;
  const postId = reference?.[1], assetId = reference?.[2];
  const [preview, setPreview] = useState<{ source: string; url: string } | null>(null);
  useEffect(() => {
    if (!postId || !assetId || typeof src !== "string") return;
    const client = getSupabaseClient();
    let generation = 0, currentUrl = "", owner = "", active = true;
    let controller: AbortController | undefined;
    let renewal: ReturnType<typeof setTimeout> | undefined;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    const clear = () => {
      generation++;
      controller?.abort();
      clearTimeout(renewal); clearTimeout(expiry);
      if (currentUrl) URL.revokeObjectURL(currentUrl);
      currentUrl = "";
      setPreview(null);
    };
    const load = async () => {
      if (!active || document.visibilityState !== "visible") return;
      const epoch = generation, started = Date.now();
      controller = new AbortController();
      const deadline = setTimeout(() => controller?.abort(), 10000);
      try {
        const { data, error } = await client.auth.getSession();
        if (!active || epoch !== generation) return;
        if (error || !data.session || (owner && owner !== data.session.user.id)) throw new Error("Unavailable");
        owner = data.session.user.id;
        const origin = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
        if (!origin) throw new Error("Unavailable");
        const response = await fetch(`${origin}/functions/v1/resolve-post-media?postId=${postId}&assetId=${assetId}`, {
          headers: { Authorization: `Bearer ${data.session.access_token}` }, cache: "no-store", signal: controller.signal,
        });
        if (!response.ok || response.headers.get("content-type") !== "image/jpeg") throw new Error("Unavailable");
        const blob = await response.blob();
        const latest = await client.auth.getSession();
        if (latest.error || latest.data.session?.user.id !== owner) throw new Error("Unavailable");
        if (!active || epoch !== generation || document.visibilityState !== "visible" || Date.now() >= started + 30000) return;
        if (!blob.size || blob.size > 5242880) throw new Error("Unavailable");
        if (currentUrl) URL.revokeObjectURL(currentUrl);
        currentUrl = URL.createObjectURL(blob);
        setPreview({ source: src, url: currentUrl });
        clearTimeout(expiry);
        expiry = setTimeout(clear, Math.max(0, started + 30000 - Date.now()));
        renewal = setTimeout(() => { void load(); }, Math.max(0, started + 20000 - Date.now()));
      } catch { if (epoch === generation) clear(); }
      finally { clearTimeout(deadline); }
    };
    const visibility = () => { clear(); if (document.visibilityState === "visible") void load(); };
    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (owner && session?.user.id !== owner)) { clear(); active = false; }
    });
    document.addEventListener("visibilitychange", visibility);
    void load();
    return () => { active = false; clear(); subscription.unsubscribe(); document.removeEventListener("visibilitychange", visibility); };
  }, [postId, assetId, src]);
  if (reference && (!preview || preview.source !== src)) return <span {...(props.className ? { className: props.className } : {})}>No preview</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img {...props} src={reference ? preview?.url : src} alt={alt ?? "Post media"} />;
}

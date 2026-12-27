"use client";

import dynamic from "next/dynamic";
import { useEffect, useId, useRef, useState } from "react";
import { StaticCart } from "./static-cart";

const CartCanvas = dynamic(() => import("./cart-canvas").then((module) => module.CartCanvas), {
  ssr: false,
  loading: () => <StaticCart className="h-full w-full" />,
});

function canRenderWebgl(): boolean {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

/**
 * The hero object. It shows a designed flat cart first and upgrades to WebGL
 * only when the device can run it and the guest has not asked for reduced motion.
 */
export function CartScene({ className }: { className?: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webgl, setWebgl] = useState(false);
  const [inView, setInView] = useState(true);
  const glowId = useId().replace(/[^a-zA-Z0-9_-]/g, "");

  // Probe WebGL after hydration so the server and first client render match the flat cart.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (canRenderWebgl()) setWebgl(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInView(entry.isIntersecting);
      },
      { rootMargin: "120px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef} className={className} aria-hidden="true">
      {webgl ? (
        <div className="h-full w-full">
          <CartCanvas active={inView} />
        </div>
      ) : (
        <StaticCart className="h-full w-full" glowId={`glow-${glowId}`} />
      )}
    </div>
  );
}

"use client";

// The full-screen stage: one 3D subject behind everything, and the copy layers on top of it.
import dynamic from "next/dynamic";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";

import { activeIndex, BEATS, trackSlots, useStory, type Beat } from "./progress";

const Scene = dynamic(() => import("./scene/Scene"), { ssr: false });

/** Without WebGL the story still reads; only the model is missing. */
class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p className="no-scene">This browser could not start the 3D view.</p>
    ) : (
      this.props.children
    );
  }
}

export default function Stage({ children }: { children: ReactNode }) {
  const beat = useStory<Beat>(() => BEATS[activeIndex()], "hero");
  const stage = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const element = stage.current!;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(element);
    const untrack = trackSlots(element);
    return () => {
      observer.disconnect();
      untrack();
    };
  }, []);

  return (
    <div className="stage" ref={stage} data-beat={beat}>
      <div className="sky sky-ember" />
      <div className="sky sky-sea" />
      <div className="canvas" data-hidden={beat === "drain"}>
        <SceneBoundary>
          <Scene visible={visible} />
        </SceneBoundary>
      </div>
      {children}
    </div>
  );
}

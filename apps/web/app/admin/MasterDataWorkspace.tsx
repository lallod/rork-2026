"use client";

import { useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { Database, Languages } from "lucide-react";
import styles from "./MasterDataWorkspace.module.css";

const LanguageCenter = dynamic(() => import("./LanguageCenter"), { loading: () => <p role="status">Loading language catalog...</p> });

export default function MasterDataWorkspace({ children }: { children: ReactNode }) {
  const [active, setActive] = useState(0);
  const [catalogVisited, setCatalogVisited] = useState(false);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  function select(index: number) { setActive(index); if (index === 1) setCatalogVisited(true); }
  return <div className={styles.root}>
    <div role="tablist" aria-label="Master data views" className={styles.tabs}>
      {[{ id: "records", title: "Product records", Icon: Database }, { id: "languages", title: "Languages", Icon: Languages }].map(({ id, title, Icon }, index) =>
        <button key={id} ref={node => { tabs.current[index] = node; }} type="button" role="tab" id={`master-${id}-tab`} aria-controls={`master-${id}-panel`} aria-selected={active === index} tabIndex={active === index ? 0 : -1} onClick={() => select(index)} onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? 0 : event.key === "End" ? 1 : 1 - index;
          select(next); tabs.current[next]?.focus();
        }}><Icon size={17} aria-hidden="true" />{title}</button>)}
    </div>
    <div role="tabpanel" id="master-records-panel" aria-labelledby="master-records-tab" hidden={active !== 0}>{children}</div>
    <div role="tabpanel" id="master-languages-panel" aria-labelledby="master-languages-tab" hidden={active !== 1}>{catalogVisited ? <LanguageCenter /> : null}</div>
  </div>;
}

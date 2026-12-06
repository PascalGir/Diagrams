import { useEffect, useRef } from "react";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";

/** Aperçu en lecture seule d'un diagramme, avec mise en évidence des changements. */
export default function PreviewViewer({ xml, added, changed }: { xml: string; added: string[]; changed: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewer = new NavigatedViewer({ container: ref.current! });
    let cancelled = false;
    viewer
      .importXML(xml)
      .then(() => {
        if (cancelled) return;
        const canvas = viewer.get("canvas") as any;
        const reg = viewer.get("elementRegistry") as any;
        canvas.zoom("fit-viewport", "auto");
        for (const id of added) if (reg.get(id)) canvas.addMarker(id, "pd-added");
        for (const id of changed) if (reg.get(id)) canvas.addMarker(id, "pd-changed");
      })
      .catch((e: unknown) => {
        if (!cancelled) console.error(e);
      });
    return () => {
      cancelled = true;
      viewer.destroy();
    };
  }, [xml, added, changed]);
  return <div className="preview-canvas" ref={ref} />;
}

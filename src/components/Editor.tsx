import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import Modeler from "bpmn-js/lib/Modeler";
import "bpmn-js/dist/assets/diagram-js.css";
import "bpmn-js/dist/assets/bpmn-js.css";
import "bpmn-js/dist/assets/bpmn-font/css/bpmn-embedded.css";
import translateModule from "../lib/translate";

export interface EditorHandle {
  importXml(xml: string, opts?: { fit?: boolean }): Promise<void>;
  saveXml(): Promise<string>;
  saveSvg(): Promise<string>;
  modeler(): any;
  fit(): void;
  zoom(delta: number): void;
  highlight(ids: string[], cls?: string): void;
  select(id: string): void;
  undo(): void;
  redo(): void;
}

interface Props {
  onChange: () => void;
  onSelect: (element: any | null) => void;
}

const Editor = forwardRef<EditorHandle, Props>(function Editor({ onChange, onSelect }, ref) {
  const container = useRef<HTMLDivElement>(null);
  const modelerRef = useRef<any>(null);
  const highlighted = useRef<{ ids: string[]; cls: string }[]>([]);
  const cb = useRef({ onChange, onSelect });
  cb.current = { onChange, onSelect };

  useEffect(() => {
    const modeler = new Modeler({
      container: container.current!,
      additionalModules: [translateModule],
    });
    modelerRef.current = modeler;
    const eventBus = modeler.get("eventBus") as any;
    eventBus.on("commandStack.changed", () => cb.current.onChange());
    eventBus.on("selection.changed", (e: any) => {
      const sel = e.newSelection;
      cb.current.onSelect(sel.length === 1 ? sel[0] : null);
    });
    eventBus.on("element.changed", (e: any) => {
      const selection = (modeler.get("selection") as any).get();
      if (selection.length === 1 && selection[0] === e.element) cb.current.onSelect(e.element);
    });
    return () => modeler.destroy();
  }, []);

  useImperativeHandle(ref, () => ({
    async importXml(xml, opts = { fit: true }) {
      const m = modelerRef.current;
      const canvas = m.get("canvas");
      const viewbox = canvas.viewbox();
      await m.importXML(xml);
      highlighted.current = [];
      if (opts.fit) canvas.zoom("fit-viewport", "auto");
      else canvas.viewbox(viewbox);
      cb.current.onSelect(null);
    },
    async saveXml() {
      const { xml } = await modelerRef.current.saveXML({ format: true });
      return xml;
    },
    async saveSvg() {
      const { svg } = await modelerRef.current.saveSVG();
      return svg;
    },
    modeler: () => modelerRef.current,
    fit() {
      modelerRef.current.get("canvas").zoom("fit-viewport", "auto");
    },
    zoom(delta) {
      const canvas = modelerRef.current.get("canvas");
      canvas.zoom(Math.max(0.2, Math.min(4, canvas.zoom() + delta)));
    },
    highlight(ids, cls = "pd-highlight") {
      const m = modelerRef.current;
      const canvas = m.get("canvas");
      const registry = m.get("elementRegistry");
      for (const h of highlighted.current.filter((h) => h.cls === cls))
        for (const id of h.ids) if (registry.get(id)) canvas.removeMarker(id, h.cls);
      highlighted.current = highlighted.current.filter((h) => h.cls !== cls);
      const present = ids.filter((id) => registry.get(id));
      for (const id of present) canvas.addMarker(id, cls);
      highlighted.current.push({ ids: present, cls });
      if (present.length) canvas.scrollToElement(registry.get(present[0]));
    },
    select(id) {
      const m = modelerRef.current;
      const el = m.get("elementRegistry").get(id);
      if (el) m.get("selection").select(el);
    },
    undo() {
      modelerRef.current.get("commandStack").undo();
    },
    redo() {
      modelerRef.current.get("commandStack").redo();
    },
  }));

  return <div className="editor-canvas" ref={container} aria-label="Éditeur de diagramme BPMN" />;
});

export default Editor;

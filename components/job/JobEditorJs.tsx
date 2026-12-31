import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";

export interface JobEditorJsHandle {
  getData: () => Promise<any>;
  setData: (data: any) => Promise<void>;
}

interface JobEditorJsProps {
  id: string;
  initialData?: any;
  placeholder?: string;
  onChange?: (data: any) => void;
}

export const buildListEditorData = (items: string[]) => {
  const clean = (items || []).map((item) => String(item).trim()).filter(Boolean);
  return {
    time: Date.now(),
    version: "2.29.1",
    blocks: clean.length
      ? [
          {
            type: "list",
            data: {
              style: "unordered",
              items: clean,
            },
          },
        ]
      : [],
  };
};

export const countEditorItems = (data: any): number => {
  const blocks = data?.blocks;
  if (!Array.isArray(blocks)) return 0;
  let total = 0;
  for (const block of blocks) {
    if (block?.type === "list" && Array.isArray(block?.data?.items)) {
      total += block.data.items.filter((item: any) =>
        String(typeof item === "string" ? item : item?.content || "")
          .replace(/<[^>]*>/g, "")
          .trim()
      ).length;
    } else if (block?.data?.text) {
      if (String(block.data.text).replace(/<[^>]*>/g, "").trim()) total += 1;
    } else if (block?.type === "table") {
      total += 1;
    }
  }
  return total;
};

export const extractEditorListItems = (data: any): string[] => {
  const blocks = data?.blocks;
  if (!Array.isArray(blocks)) return [];
  const items: string[] = [];
  for (const block of blocks) {
    if (block?.type === "list" && Array.isArray(block?.data?.items)) {
      for (const item of block.data.items) {
        const text =
          typeof item === "string" ? item : String(item?.content || "");
        if (text.replace(/<[^>]*>/g, "").trim()) {
          items.push(text.trim());
        }
      }
    } else if (block?.data?.text) {
      const text = String(block.data.text).trim();
      if (text.replace(/<[^>]*>/g, "").trim()) {
        items.push(text);
      }
    }
  }
  return items;
};

const JobEditorJs = forwardRef<JobEditorJsHandle, JobEditorJsProps>(
  function JobEditorJs({ id, initialData, placeholder, onChange }, ref) {
    const holderRef = useRef<HTMLDivElement | null>(null);
    const instanceRef = useRef<any>(null);
    const readyPromiseRef = useRef<Promise<void> | null>(null);
    const onChangeRef = useRef(onChange);
    const initialDataRef = useRef(initialData);

    onChangeRef.current = onChange;

    useEffect(() => {
      if (typeof window === "undefined" || !holderRef.current) return;

      const container = holderRef.current;
      // Clear any stale DOM from a prior StrictMode mount
      container.innerHTML = "";
      // Mount Editor.js into a dedicated child node so async teardown can never duplicate UI
      const mountNode = document.createElement("div");
      container.appendChild(mountNode);

      let destroyed = false;
      let editor: any = null;

      try {
        const EditorJS = require("@editorjs/editorjs").default;
        const List = require("@editorjs/list");
        const Header = require("@editorjs/header");
        const Table = require("@editorjs/table");

        editor = new EditorJS({
          holder: mountNode,
          data: initialDataRef.current || {
            time: Date.now(),
            blocks: [],
            version: "2.29.1",
          },
          placeholder: placeholder || "Start typing...",
          inlineToolbar: true,
          tools: {
            header: {
              class: Header,
              inlineToolbar: true,
              config: {
                placeholder: "Enter heading",
                levels: [2, 3, 4],
                defaultLevel: 3,
              },
            },
            list: {
              class: List,
              inlineToolbar: true,
              config: {
                defaultStyle: "unordered",
              },
            },
            table: {
              class: Table,
              inlineToolbar: true,
            },
          },
          onChange: async () => {
            if (destroyed || !onChangeRef.current || !editor) return;
            try {
              const saved = await editor.save();
              if (!destroyed && onChangeRef.current) {
                onChangeRef.current(saved);
              }
            } catch {
              // ignore transient save errors during teardown
            }
          },
        });

        instanceRef.current = editor;
        readyPromiseRef.current = editor.isReady;
      } catch (err) {
        console.error("Failed to initialize Editor.js in modal:", err);
      }

      // Intercept paste inside list items so copied <ul>/<li> bullets insert
      // at the exact cursor position instead of creating a new list block at the end.
      const handleListPaste = (e: ClipboardEvent) => {
        const selection = window.getSelection();
        if (!selection || !selection.rangeCount) return;

        const anchorNode = selection.anchorNode;
        const anchorEl =
          anchorNode instanceof HTMLElement
            ? anchorNode
            : anchorNode?.parentElement;
        const listItem = anchorEl?.closest("li.cdx-list__item") as HTMLLIElement | null;
        if (!listItem || !mountNode.contains(listItem)) return;

        const rawPlain = e.clipboardData?.getData("text/plain") || "";
        if (!rawPlain.trim()) return;

        const lines = rawPlain
          .split(/\r?\n/)
          .map((line) => line.replace(/^\s*([•▸►▶\-*]|\d+[.)])\s+/, "").trim())
          .filter(Boolean);
        if (!lines.length) return;

        e.preventDefault();
        e.stopPropagation();

        if (lines.length === 1) {
          // Insert directly at the exact cursor position (preserves inline text & undo)
          const range = selection.getRangeAt(0);
          range.deleteContents();
          const textNode = document.createTextNode(lines[0]);
          range.insertNode(textNode);
          range.setStartAfter(textNode);
          range.collapse(true);
          selection.removeAllRanges();
          selection.addRange(range);
        } else {
          const range = selection.getRangeAt(0);
          range.deleteContents();

          // Split current <li> around the cursor position
          const beforeRange = document.createRange();
          beforeRange.selectNodeContents(listItem);
          beforeRange.setEnd(range.startContainer, range.startOffset);

          const afterRange = document.createRange();
          afterRange.selectNodeContents(listItem);
          afterRange.setStart(range.endContainer, range.endOffset);

          const beforeText = beforeRange.toString();
          const afterText = afterRange.toString();

          listItem.textContent = `${beforeText}${lines[0]}`;

          let insertAfter: Element = listItem;
          let lastLi: HTMLLIElement = listItem;

          for (let i = 1; i < lines.length; i++) {
            const newLi = document.createElement("li");
            newLi.className = listItem.className;
            const isLast = i === lines.length - 1;
            newLi.textContent = isLast ? `${lines[i]}${afterText}` : lines[i];
            insertAfter.after(newLi);
            insertAfter = newLi;
            lastLi = newLi;
          }

          // Place caret right after the last pasted text
          const caretRange = document.createRange();
          const lastTextNode = lastLi.firstChild;
          if (lastTextNode) {
            const offset = Math.max(0, (lastTextNode.textContent || "").length - afterText.length);
            caretRange.setStart(lastTextNode, offset);
          } else {
            caretRange.selectNodeContents(lastLi);
          }
          caretRange.collapse(true);
          selection.removeAllRanges();
          selection.addRange(caretRange);
        }

        // Notify Editor.js and React state
        listItem.dispatchEvent(new Event("input", { bubbles: true }));
        if (editor && onChangeRef.current) {
          Promise.resolve(editor.isReady)
            .then(() => editor.save())
            .then((saved: any) => {
              if (!destroyed && onChangeRef.current) {
                onChangeRef.current(saved);
              }
            })
            .catch(() => {
              // ignore
            });
        }
      };

      mountNode.addEventListener("paste", handleListPaste, true);

      return () => {
        destroyed = true;
        mountNode.removeEventListener("paste", handleListPaste, true);
        // Detach this mount's DOM immediately so a subsequent StrictMode mount starts clean
        mountNode.remove();
        if (instanceRef.current === editor) {
          instanceRef.current = null;
          readyPromiseRef.current = null;
        }
        if (editor?.destroy) {
          Promise.resolve(editor.isReady)
            .then(() => {
              try {
                editor.destroy();
              } catch {
                // ignore
              }
            })
            .catch(() => {
              try {
                editor.destroy();
              } catch {
                // ignore
              }
            });
        }
      };
    }, [placeholder]);

    useImperativeHandle(ref, () => ({
      getData: async () => {
        const editor = instanceRef.current;
        if (!editor) return null;
        try {
          if (readyPromiseRef.current) await readyPromiseRef.current;
          return await editor.save();
        } catch {
          return null;
        }
      },
      setData: async (data: any) => {
        const editor = instanceRef.current;
        if (!editor) return;
        try {
          if (readyPromiseRef.current) await readyPromiseRef.current;
          await editor.render(
            data && Array.isArray(data.blocks)
              ? data
              : { time: Date.now(), blocks: [], version: "2.29.1" }
          );
        } catch (err) {
          console.error("Failed to render data in modal Editor.js:", err);
        }
      },
    }));

    return (
      <div className="job-modal-editor h-full min-h-[220px] rounded-xl border border-gray-200 bg-white px-4 py-3 transition focus-within:border-[#243f90] focus-within:ring-2 focus-within:ring-indigo-100">
        <div id={id} ref={holderRef} className="min-h-[190px] text-sm" />
      </div>
    );
  }
);

export default JobEditorJs;

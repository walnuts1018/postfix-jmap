import {
  DockedToolbar,
  Icon,
  IconButton,
  PlainTooltip,
  TooltipTrigger,
} from "@kyralabs/m3exp-web/react";
import { Link } from "@tiptap/extension-link";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Underline } from "@tiptap/extension-underline";
import { EditorContent, useEditor } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";

import styles from "./RichTextEditor.module.css";

interface RichTextEditorProps {
  mode: "rich" | "plain";
  onModeChange: (mode: "rich" | "plain") => void;
  htmlValue: string;
  plainValue: string;
  onHtmlChange: (html: string) => void;
  onPlainChange: (text: string) => void;
  placeholder?: string;
}

export function RichTextEditor({
  mode,
  onModeChange,
  htmlValue,
  plainValue,
  onHtmlChange,
  onPlainChange,
  placeholder,
}: RichTextEditorProps) {
  const { t } = useTranslation();

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      Underline,
      Link.configure({
        openOnClick: false,
        autolink: true,
        HTMLAttributes: {
          rel: "noopener noreferrer nofollow",
          target: "_blank",
        },
      }),
      Placeholder.configure({
        placeholder: placeholder ?? t("composer.messagePlaceholder"),
      }),
    ],
    content: htmlValue,
    immediatelyRender: false,
    onUpdate: ({ editor: inst }) => {
      onHtmlChange(inst.getHTML());
    },
  });

  useEffect(() => {
    if (!editor || mode !== "rich") return;
    if (htmlValue === "") {
      if (editor.getHTML() !== "<p></p>") {
        editor.commands.clearContent(false);
      }
      return;
    }
    if (editor.getHTML() !== htmlValue) {
      editor.commands.setContent(htmlValue, { emitUpdate: false });
    }
  }, [editor, htmlValue, mode]);

  const handleSetLink = useCallback(() => {
    if (!editor) return;
    const attrs: unknown = editor.getAttributes("link");
    const prev =
      typeof attrs === "object" &&
      attrs !== null &&
      "href" in attrs &&
      typeof attrs.href === "string"
        ? attrs.href
        : undefined;
    const url = window.prompt("URL", prev ?? "https://");
    if (url === null) return;
    if (url.trim() === "") {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    if (!/^(https?:|mailto:)/i.test(url.trim())) return;
    editor.chain().focus().extendMarkRange("link").setLink({ href: url.trim() }).run();
  }, [editor]);

  return (
    <div className={styles.editorWrap}>
      {mode === "rich" ? (
        <div className={styles.content}>
          <EditorContent editor={editor} />
        </div>
      ) : (
        <textarea
          className={styles.plainTextarea}
          value={plainValue}
          onChange={(e) => onPlainChange(e.target.value)}
          placeholder={placeholder ?? t("composer.messagePlaceholder")}
          aria-label={t("composer.message")}
        />
      )}

      <DockedToolbar
        className={styles.toolbar}
        arrangement="spread"
        aria-label={t("composer.message")}
      >
        {mode === "rich" && editor ? (
          <>
            <TooltipTrigger>
              <IconButton
                size="s"
                variant="standard"
                isSelected={editor.isActive("bold")}
                aria-label={t("composer.toolbar.bold")}
                onPress={() => editor.chain().focus().toggleBold().run()}
              >
                <Icon name="format_bold" />
              </IconButton>
              <PlainTooltip>{t("composer.toolbar.bold")}</PlainTooltip>
            </TooltipTrigger>
            <TooltipTrigger>
              <IconButton
                size="s"
                variant="standard"
                isSelected={editor.isActive("italic")}
                aria-label={t("composer.toolbar.italic")}
                onPress={() => editor.chain().focus().toggleItalic().run()}
              >
                <Icon name="format_italic" />
              </IconButton>
              <PlainTooltip>{t("composer.toolbar.italic")}</PlainTooltip>
            </TooltipTrigger>
            <TooltipTrigger>
              <IconButton
                size="s"
                variant="standard"
                isSelected={editor.isActive("underline")}
                aria-label={t("composer.toolbar.underline")}
                onPress={() => editor.chain().focus().toggleUnderline().run()}
              >
                <Icon name="format_underlined" />
              </IconButton>
              <PlainTooltip>{t("composer.toolbar.underline")}</PlainTooltip>
            </TooltipTrigger>
            <TooltipTrigger>
              <IconButton
                size="s"
                variant="standard"
                isSelected={editor.isActive("bulletList")}
                aria-label={t("composer.toolbar.bulletList")}
                onPress={() => editor.chain().focus().toggleBulletList().run()}
              >
                <Icon name="format_list_bulleted" />
              </IconButton>
              <PlainTooltip>{t("composer.toolbar.bulletList")}</PlainTooltip>
            </TooltipTrigger>
            <TooltipTrigger>
              <IconButton
                size="s"
                variant="standard"
                isSelected={editor.isActive("blockquote")}
                aria-label={t("composer.toolbar.quote")}
                onPress={() => editor.chain().focus().toggleBlockquote().run()}
              >
                <Icon name="format_quote" />
              </IconButton>
              <PlainTooltip>{t("composer.toolbar.quote")}</PlainTooltip>
            </TooltipTrigger>
            <TooltipTrigger>
              <IconButton
                size="s"
                variant="standard"
                isSelected={editor.isActive("link")}
                aria-label={t("composer.toolbar.link")}
                onPress={handleSetLink}
              >
                <Icon name="link" />
              </IconButton>
              <PlainTooltip>{t("composer.toolbar.link")}</PlainTooltip>
            </TooltipTrigger>
            <TooltipTrigger>
              <IconButton
                size="s"
                variant="standard"
                aria-label={t("composer.toolbar.clearFormat")}
                onPress={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
              >
                <Icon name="format_clear" />
              </IconButton>
              <PlainTooltip>{t("composer.toolbar.clearFormat")}</PlainTooltip>
            </TooltipTrigger>
          </>
        ) : null}

        <TooltipTrigger>
          <IconButton
            size="s"
            variant="standard"
            isSelected={mode === "plain"}
            aria-label={mode === "rich" ? t("composer.plainTextMode") : t("composer.richTextMode")}
            onPress={() => onModeChange(mode === "rich" ? "plain" : "rich")}
          >
            <Icon name="code" />
          </IconButton>
          <PlainTooltip>
            {mode === "rich" ? t("composer.plainTextMode") : t("composer.richTextMode")}
          </PlainTooltip>
        </TooltipTrigger>
      </DockedToolbar>
    </div>
  );
}

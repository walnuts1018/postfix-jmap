import { Icon, IconButton } from "@kyralabs/m3exp-web/react";
import {
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import type { DensityMode, MailAccount, SwipeAction, ThreadListItemData } from "#/shared/api";

import { getAccountBadgeTone, getAccountShortLabel } from "#/entities/account";
import { formatRelativeDate } from "#/shared/lib";

import styles from "./ThreadListItem.module.css";

interface ThreadListItemProps {
  item: ThreadListItemData;
  allAccounts: MailAccount[];
  showAccountBadge: boolean;
  isActive: boolean;
  isSelected: boolean;
  isFocused: boolean;
  density: DensityMode;
  swipeRightAction: SwipeAction;
  swipeLeftAction: SwipeAction;
  onOpen: (item: ThreadListItemData) => void;
  onToggleSelect: (item: ThreadListItemData) => void;
  onToggleStar: (item: ThreadListItemData) => void;
  onSwipeAction: (item: ThreadListItemData, action: SwipeAction) => void;
}

const SWIPE_THRESHOLD = 84;
const SWIPE_MAX = 140;

function getSwipeIcon(action: SwipeAction, isUnread: boolean): string {
  switch (action) {
    case "archive":
      return "archive";
    case "trash":
      return "delete";
    case "toggleRead":
      return isUnread ? "mark_email_read" : "mark_email_unread";
    case "toggleStar":
      return "star";
    case "none":
      return "";
  }
}

export function ThreadListItem({
  item,
  allAccounts,
  showAccountBadge,
  isActive,
  isSelected,
  isFocused,
  density,
  swipeRightAction,
  swipeLeftAction,
  onOpen,
  onToggleSelect,
  onToggleStar,
  onSwipeAction,
}: ThreadListItemProps) {
  const { i18n, t } = useTranslation();
  const { email, accountId, accountAddress, threadMessageCount } = item;
  const isUnread = !email.keywords["$seen"];
  const isStarred = Boolean(email.keywords["$flagged"]);
  const senderLabel = email.from[0]?.name || email.from[0]?.email || t("common.unknown");
  const initial = (senderLabel.trim()[0] ?? "?").toUpperCase();
  const tone = getAccountBadgeTone(accountId, allAccounts);

  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const isHorizontalRef = useRef<boolean | null>(null);
  const swipedRef = useRef(false);
  const wheelOffsetRef = useRef(0);
  const wheelTimerRef = useRef<number | null>(null);
  const wheelTriggeredRef = useRef(false);
  const [dragX, setDragX] = useState(0);

  useEffect(() => {
    return () => {
      if (wheelTimerRef.current !== null) window.clearTimeout(wheelTimerRef.current);
    };
  }, []);

  const clampDrag = (raw: number): number => {
    if (raw > 0 && swipeRightAction === "none") return 0;
    if (raw < 0 && swipeLeftAction === "none") return 0;
    return Math.max(-SWIPE_MAX, Math.min(SWIPE_MAX, raw));
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") return;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    isHorizontalRef.current = null;
    swipedRef.current = false;
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (startXRef.current === null || startYRef.current === null) return;
    const dx = e.clientX - startXRef.current;
    const dy = e.clientY - startYRef.current;

    if (isHorizontalRef.current === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
      isHorizontalRef.current = Math.abs(dx) > Math.abs(dy);
      if (isHorizontalRef.current) {
        e.currentTarget.setPointerCapture(e.pointerId);
      } else {
        startXRef.current = null;
        startYRef.current = null;
        return;
      }
    }

    if (!isHorizontalRef.current) return;
    const clamped = clampDrag(dx);
    if (clamped !== 0) {
      swipedRef.current = true;
      setDragX(clamped);
    }
  };

  const handlePointerEnd = () => {
    if (startXRef.current === null && dragX === 0) return;
    if (dragX >= SWIPE_THRESHOLD && swipeRightAction !== "none") {
      onSwipeAction(item, swipeRightAction);
    } else if (dragX <= -SWIPE_THRESHOLD && swipeLeftAction !== "none") {
      onSwipeAction(item, swipeLeftAction);
    }
    startXRef.current = null;
    startYRef.current = null;
    isHorizontalRef.current = null;
    setDragX(0);
  };

  // Trackpad two-finger horizontal swipe mirrors touch swipe behavior.
  const handleWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaX) < 4 || Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.4) return;
    if (wheelTriggeredRef.current) return;
    // Match Gmail direction: scrolling fingers right (negative deltaX) reveals left/archive action.
    const next = clampDrag(wheelOffsetRef.current - e.deltaX * 0.9);
    if (next === 0) return;

    wheelOffsetRef.current = next;
    setDragX(next);

    if (wheelTimerRef.current !== null) window.clearTimeout(wheelTimerRef.current);
    wheelTimerRef.current = window.setTimeout(() => {
      const finalOffset = wheelOffsetRef.current;
      wheelOffsetRef.current = 0;
      setDragX(0);
      if (finalOffset >= SWIPE_THRESHOLD && swipeRightAction !== "none") {
        wheelTriggeredRef.current = true;
        onSwipeAction(item, swipeRightAction);
      } else if (finalOffset <= -SWIPE_THRESHOLD && swipeLeftAction !== "none") {
        wheelTriggeredRef.current = true;
        onSwipeAction(item, swipeLeftAction);
      }
      window.setTimeout(() => {
        wheelTriggeredRef.current = false;
      }, 280);
    }, 140);
  };

  const rowClass = [
    styles.row,
    density === "compact" ? styles.rowCompact : "",
    isActive ? styles.rowActive : "",
    isSelected ? styles.rowSelected : "",
    isFocused ? styles.rowFocused : "",
  ]
    .filter(Boolean)
    .join(" ");

  const activeSwipeAction = dragX > 0 ? swipeRightAction : dragX < 0 ? swipeLeftAction : "none";
  const swipeIcon = getSwipeIcon(activeSwipeAction, isUnread);
  const swipeIsTrash = activeSwipeAction === "trash";
  const swipeArmed = Math.abs(dragX) >= SWIPE_THRESHOLD;

  return (
    <div className={styles.swipeWrap} onWheel={handleWheel}>
      <div
        className={[
          styles.swipeBg,
          Math.abs(dragX) > 12 ? styles.swipeBgVisible : "",
          swipeIsTrash ? styles.swipeBgTrash : "",
          swipeArmed ? styles.swipeBgArmed : "",
        ]
          .filter(Boolean)
          .join(" ")}
        aria-hidden="true"
      >
        <span className={styles.swipeIconSlot}>
          {dragX > 0 && swipeIcon ? <Icon name={swipeIcon} /> : null}
        </span>
        <span className={styles.swipeIconSlot}>
          {dragX < 0 && swipeIcon ? <Icon name={swipeIcon} /> : null}
        </span>
      </div>

      <div
        className={rowClass}
        style={dragX !== 0 ? { transform: `translateX(${dragX}px)` } : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        <button
          type="button"
          className={[
            styles.avatarBtn,
            density === "compact" ? styles.avatarBtnCompact : "",
            isSelected ? styles.avatarBtnSelected : "",
          ]
            .filter(Boolean)
            .join(" ")}
          style={!isSelected ? { backgroundColor: tone.bg, color: tone.fg } : undefined}
          aria-label={t("mail.selectMessage", { subject: email.subject || t("common.noSubject") })}
          aria-pressed={isSelected}
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect(item);
          }}
        >
          {isSelected ? <Icon name="check" /> : initial}
        </button>

        <button
          type="button"
          className={styles.contentBtn}
          onClick={() => {
            if (swipedRef.current) {
              swipedRef.current = false;
              return;
            }
            onOpen(item);
          }}
        >
          <div className={styles.topLine}>
            {isUnread ? <span className={styles.unreadDot} aria-hidden="true" /> : null}
            <span
              className={[styles.sender, isUnread ? styles.senderUnread : ""]
                .filter(Boolean)
                .join(" ")}
            >
              {senderLabel}
            </span>
            {threadMessageCount > 1 ? (
              <span className={styles.countBadge}>{threadMessageCount}</span>
            ) : null}
          </div>

          <div className={styles.subjectLine}>
            <span
              className={[styles.subject, isUnread ? styles.subjectUnread : ""]
                .filter(Boolean)
                .join(" ")}
            >
              {email.subject || t("common.noSubject")}
            </span>
          </div>

          {density === "comfortable" && email.preview ? (
            <div className={styles.preview}>{email.preview}</div>
          ) : null}

          {showAccountBadge || email.hasAttachment ? (
            <div className={styles.metaRow}>
              {showAccountBadge ? (
                <span
                  className={styles.accountBadge}
                  style={{ backgroundColor: tone.bg, color: tone.fg }}
                >
                  {getAccountShortLabel(accountAddress)}
                </span>
              ) : null}
              {email.hasAttachment ? (
                <Icon name="attach_file" opticalSize={16} label={t("mail.hasAttachment")} />
              ) : null}
            </div>
          ) : null}
        </button>

        <div className={styles.trailing}>
          <span
            className={[styles.date, isUnread ? styles.dateUnread : ""].filter(Boolean).join(" ")}
          >
            {formatRelativeDate(email.receivedAt, i18n.language)}
          </span>
          <IconButton
            size="s"
            variant="standard"
            className={isStarred ? styles.starActive : undefined}
            aria-label={isStarred ? t("mail.actions.unstar") : t("mail.actions.star")}
            onPress={() => onToggleStar(item)}
          >
            <Icon name="star" fill={isStarred} />
          </IconButton>
        </div>

        <div className={styles.hoverActions} role="toolbar" aria-label={t("mail.bulkActions")}>
          <IconButton
            size="s"
            variant="standard"
            aria-label={t("mail.actions.archive")}
            onPress={() => onSwipeAction(item, "archive")}
          >
            <Icon name="archive" />
          </IconButton>
          <IconButton
            size="s"
            variant="standard"
            aria-label={t("mail.actions.delete")}
            onPress={() => onSwipeAction(item, "trash")}
          >
            <Icon name="delete" />
          </IconButton>
          <IconButton
            size="s"
            variant="standard"
            aria-label={isUnread ? t("mail.actions.markRead") : t("mail.actions.markUnread")}
            onPress={() => onSwipeAction(item, "toggleRead")}
          >
            <Icon name={isUnread ? "mark_email_read" : "mark_email_unread"} />
          </IconButton>
          <IconButton
            size="s"
            variant="standard"
            className={isStarred ? styles.starActive : undefined}
            aria-label={isStarred ? t("mail.actions.unstar") : t("mail.actions.star")}
            onPress={() => onToggleStar(item)}
          >
            <Icon name="star" fill={isStarred} />
          </IconButton>
        </div>
      </div>
    </div>
  );
}

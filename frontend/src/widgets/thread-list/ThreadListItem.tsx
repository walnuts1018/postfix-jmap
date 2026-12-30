import { Icon, IconButton } from "@kyralabs/m3exp-web/react";
import { type PointerEvent as ReactPointerEvent, useRef, useState } from "react";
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

function getSwipeIcon(action: SwipeAction): string {
  switch (action) {
    case "archive":
      return "archive";
    case "trash":
      return "delete";
    case "toggleRead":
      return "mark_email_read";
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
  const [dragX, setDragX] = useState(0);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") return;
    startXRef.current = e.clientX;
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (startXRef.current === null) return;
    const dx = e.clientX - startXRef.current;
    if (dx > 0 && swipeRightAction === "none") return;
    if (dx < 0 && swipeLeftAction === "none") return;
    if (Math.abs(dx) > 10) {
      setDragX(Math.max(-140, Math.min(140, dx)));
    }
  };

  const handlePointerEnd = () => {
    if (startXRef.current === null) return;
    if (dragX >= SWIPE_THRESHOLD && swipeRightAction !== "none") {
      onSwipeAction(item, swipeRightAction);
    } else if (dragX <= -SWIPE_THRESHOLD && swipeLeftAction !== "none") {
      onSwipeAction(item, swipeLeftAction);
    }
    startXRef.current = null;
    setDragX(0);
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

  const swipeIcon =
    dragX > 0 ? getSwipeIcon(swipeRightAction) : dragX < 0 ? getSwipeIcon(swipeLeftAction) : "";
  const swipeIsTrash =
    (dragX > 0 && swipeRightAction === "trash") || (dragX < 0 && swipeLeftAction === "trash");

  return (
    <div className={styles.swipeWrap}>
      <div
        className={[
          styles.swipeBg,
          Math.abs(dragX) > 20 ? styles.swipeBgVisible : "",
          swipeIsTrash ? styles.swipeBgTrash : "",
        ]
          .filter(Boolean)
          .join(" ")}
        aria-hidden="true"
      >
        <span>{dragX > 0 && swipeIcon ? <Icon name={swipeIcon} /> : null}</span>
        <span>{dragX < 0 && swipeIcon ? <Icon name={swipeIcon} /> : null}</span>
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

        <button type="button" className={styles.contentBtn} onClick={() => onOpen(item)}>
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
            size="xs"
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

import { Icon, IconButton } from "@kyralabs/m3exp-web/react";
import { useCallback, useEffect, useRef, useState } from "react";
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
  isTrashFolder?: boolean;
  onOpen: (item: ThreadListItemData) => void;
  onToggleSelect: (item: ThreadListItemData) => void;
  onToggleStar: (item: ThreadListItemData) => void;
  onSwipeAction: (item: ThreadListItemData, action: SwipeAction) => void;
}

const DIRECTION_LOCK_SLOP = 10;
const SLIDE_OUT_MS = 220;
const COLLAPSE_MS = 200;

type SwipePhase = "idle" | "dragging" | "slidingOut" | "collapsing";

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

function isRemovalAction(action: SwipeAction): boolean {
  return action === "archive" || action === "trash";
}

function getSwipeThreshold(rowWidth: number): number {
  return Math.max(120, Math.min(200, Math.round(rowWidth * 0.4)));
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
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
  isTrashFolder = false,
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

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const rowRef = useRef<HTMLDivElement | null>(null);
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const touchIdRef = useRef<number | null>(null);
  const lockedRef = useRef<"horizontal" | "vertical" | null>(null);
  const swipedRef = useRef(false);
  const dragXRef = useRef(0);
  const thresholdRef = useRef(140);
  const phaseRef = useRef<SwipePhase>("idle");
  const slideTimerRef = useRef<number | null>(null);
  const collapseTimerRef = useRef<number | null>(null);
  const resetTimerRef = useRef<number | null>(null);

  const [phase, setPhase] = useState<SwipePhase>("idle");
  const [dragX, setDragX] = useState(0);
  const [exitDir, setExitDir] = useState<"left" | "right" | null>(null);
  const [threshold, setThreshold] = useState(140);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    return () => {
      if (slideTimerRef.current !== null) window.clearTimeout(slideTimerRef.current);
      if (collapseTimerRef.current !== null) window.clearTimeout(collapseTimerRef.current);
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
    };
  }, []);

  const resetGesture = useCallback(() => {
    startXRef.current = null;
    startYRef.current = null;
    touchIdRef.current = null;
    lockedRef.current = null;
    dragXRef.current = 0;
  }, []);

  const triggerAnimatedAction = useCallback(
    (action: SwipeAction, direction: "left" | "right") => {
      if (!isRemovalAction(action) || prefersReducedMotion()) {
        resetGesture();
        phaseRef.current = "idle";
        setPhase("idle");
        setDragX(0);
        setExitDir(null);
        onSwipeAction(item, action);
        return;
      }

      resetGesture();
      setExitDir(direction);
      phaseRef.current = "slidingOut";
      setPhase("slidingOut");

      slideTimerRef.current = window.setTimeout(() => {
        phaseRef.current = "collapsing";
        setPhase("collapsing");
        collapseTimerRef.current = window.setTimeout(() => {
          onSwipeAction(item, action);
          // Failsafe: if the row stays mounted (e.g. missing archive mailbox), restore it.
          resetTimerRef.current = window.setTimeout(() => {
            phaseRef.current = "idle";
            setPhase("idle");
            setExitDir(null);
            setDragX(0);
          }, 250);
        }, COLLAPSE_MS);
      }, SLIDE_OUT_MS);
    },
    [item, onSwipeAction, resetGesture],
  );

  const clampDrag = useCallback(
    (raw: number): number => {
      if (raw > 0 && swipeRightAction === "none") return 0;
      if (raw < 0 && swipeLeftAction === "none") return 0;
      return raw;
    },
    [swipeLeftAction, swipeRightAction],
  );

  const swipeRightRef = useRef(swipeRightAction);
  const swipeLeftRef = useRef(swipeLeftAction);
  const clampDragRef = useRef(clampDrag);
  const triggerActionRef = useRef(triggerAnimatedAction);

  useEffect(() => {
    swipeRightRef.current = swipeRightAction;
    swipeLeftRef.current = swipeLeftAction;
    clampDragRef.current = clampDrag;
    triggerActionRef.current = triggerAnimatedAction;
  }, [clampDrag, swipeLeftAction, swipeRightAction, triggerAnimatedAction]);

  // Use native touch events with passive: false so horizontal swipes win over PullToRefresh
  // and vertical scroll on iOS Safari / Android Chrome without pointer-capture cancellation.
  useEffect(() => {
    const el = rowRef.current;
    if (!el) return;

    const findTouch = (list: TouchList, id: number): Touch | undefined => {
      for (const touch of Array.from(list)) {
        if (touch.identifier === id) return touch;
      }
      return undefined;
    };

    const finish = (allowCommit: boolean) => {
      if (phaseRef.current === "slidingOut" || phaseRef.current === "collapsing") return;
      const finalX = dragXRef.current;
      const wasHorizontal = lockedRef.current === "horizontal";
      const currentThreshold = thresholdRef.current;

      if (allowCommit && wasHorizontal) {
        if (finalX >= currentThreshold && swipeRightRef.current !== "none") {
          triggerActionRef.current(swipeRightRef.current, "right");
          return;
        }
        if (finalX <= -currentThreshold && swipeLeftRef.current !== "none") {
          triggerActionRef.current(swipeLeftRef.current, "left");
          return;
        }
      }

      resetGesture();
      phaseRef.current = "idle";
      setPhase("idle");
      setDragX(0);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if (phaseRef.current === "slidingOut" || phaseRef.current === "collapsing") return;
      const touch = e.touches[0];
      if (!touch) return;
      startXRef.current = touch.clientX;
      startYRef.current = touch.clientY;
      touchIdRef.current = touch.identifier;
      lockedRef.current = null;
      swipedRef.current = false;
      dragXRef.current = 0;
      const width = wrapRef.current?.getBoundingClientRect().width ?? 360;
      const nextThreshold = getSwipeThreshold(width);
      thresholdRef.current = nextThreshold;
      setThreshold(nextThreshold);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (touchIdRef.current === null) return;
      if (startXRef.current === null || startYRef.current === null) return;
      if (lockedRef.current === "vertical") return;
      const touch = findTouch(e.touches, touchIdRef.current);
      if (!touch) return;

      const dx = touch.clientX - startXRef.current;
      const dy = touch.clientY - startYRef.current;

      if (lockedRef.current === null) {
        if (Math.abs(dx) < DIRECTION_LOCK_SLOP && Math.abs(dy) < DIRECTION_LOCK_SLOP) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.25) {
          const clamped = clampDragRef.current(dx);
          if (clamped === 0) {
            lockedRef.current = "vertical";
            return;
          }
          lockedRef.current = "horizontal";
          swipedRef.current = true;
          phaseRef.current = "dragging";
          setPhase("dragging");
        } else {
          lockedRef.current = "vertical";
          return;
        }
      }

      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      const clamped = clampDragRef.current(dx);
      dragXRef.current = clamped;
      setDragX(clamped);
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (touchIdRef.current === null) return;
      if (!findTouch(e.changedTouches, touchIdRef.current)) return;
      finish(true);
    };

    const onTouchCancel = (e: TouchEvent) => {
      if (touchIdRef.current === null) return;
      if (!findTouch(e.changedTouches, touchIdRef.current)) return;
      finish(false);
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchCancel, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchCancel);
    };
  }, [resetGesture]);

  const effectiveDir = exitDir ?? (dragX > 0 ? "right" : dragX < 0 ? "left" : null);
  const activeSwipeAction =
    effectiveDir === "right"
      ? swipeRightAction
      : effectiveDir === "left"
        ? swipeLeftAction
        : "none";
  const swipeIcon = getSwipeIcon(activeSwipeAction, isUnread);
  const swipeIsTrash = activeSwipeAction === "trash";
  const swipeArmed =
    phase === "slidingOut" || phase === "collapsing" || Math.abs(dragX) >= threshold;

  const rowClass = [
    styles.row,
    density === "compact" ? styles.rowCompact : "",
    isActive ? styles.rowActive : "",
    isSelected ? styles.rowSelected : "",
    isFocused ? styles.rowFocused : "",
    phase === "dragging" ? styles.rowDragging : "",
    phase === "slidingOut" && exitDir === "right" ? styles.rowExitRight : "",
    phase === "slidingOut" && exitDir === "left" ? styles.rowExitLeft : "",
    phase === "collapsing" ? styles.rowCollapsed : "",
  ]
    .filter(Boolean)
    .join(" ");

  const outerClass = [
    styles.collapseOuter,
    phase === "collapsing" ? styles.collapseOuterClosing : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={outerClass}>
      <div className={styles.collapseInner}>
        <div ref={wrapRef} className={styles.swipeWrap}>
          <div
            className={[
              styles.swipeBg,
              effectiveDir !== null && (Math.abs(dragX) > 12 || phase !== "idle")
                ? styles.swipeBgVisible
                : "",
              swipeIsTrash ? styles.swipeBgTrash : "",
              swipeArmed ? styles.swipeBgArmed : "",
            ]
              .filter(Boolean)
              .join(" ")}
            aria-hidden="true"
          >
            <span className={styles.swipeIconSlot}>
              {effectiveDir === "right" && swipeIcon ? <Icon name={swipeIcon} /> : null}
            </span>
            <span className={styles.swipeIconSlot}>
              {effectiveDir === "left" && swipeIcon ? <Icon name={swipeIcon} /> : null}
            </span>
          </div>

          <div
            ref={rowRef}
            className={rowClass}
            style={phase === "dragging" ? { transform: `translateX(${dragX}px)` } : undefined}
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
              aria-label={t("mail.selectMessage", {
                subject: email.subject || t("common.noSubject"),
              })}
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
                className={[styles.date, isUnread ? styles.dateUnread : ""]
                  .filter(Boolean)
                  .join(" ")}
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
                onPress={() => triggerAnimatedAction("archive", "right")}
              >
                <Icon name="archive" />
              </IconButton>
              <IconButton
                size="s"
                variant="standard"
                aria-label={isTrashFolder ? t("mail.deletePermanently") : t("mail.actions.delete")}
                onPress={() => triggerAnimatedAction("trash", "left")}
              >
                <Icon name={isTrashFolder ? "delete_forever" : "delete"} />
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
      </div>
    </div>
  );
}

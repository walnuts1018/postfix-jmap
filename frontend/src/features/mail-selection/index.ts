import { useCallback, useMemo, useState } from "react";

export interface SelectedThreadEntry {
  accountId: string;
  threadId: string;
  emailIds: string[];
}

export function selectionKey(accountId: string, threadId: string): string {
  return `${accountId}::${threadId}`;
}

export function useMailSelection() {
  const [selectedMap, setSelectedMap] = useState<Map<string, SelectedThreadEntry>>(() => new Map());

  const toggle = useCallback((accountId: string, threadId: string, emailIds: string[]) => {
    const key = selectionKey(accountId, threadId);
    setSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(key)) next.delete(key);
      else next.set(key, { accountId, threadId, emailIds });
      return next;
    });
  }, []);

  const selectAll = useCallback((items: SelectedThreadEntry[]) => {
    const next = new Map<string, SelectedThreadEntry>();
    for (const item of items) {
      next.set(selectionKey(item.accountId, item.threadId), item);
    }
    setSelectedMap(next);
  }, []);

  const clear = useCallback(() => {
    setSelectedMap(new Map());
  }, []);

  const isSelected = useCallback(
    (accountId: string, threadId: string) => selectedMap.has(selectionKey(accountId, threadId)),
    [selectedMap],
  );

  const selectedCount = selectedMap.size;

  const groupedByAccount = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const entry of selectedMap.values()) {
      const set = map.get(entry.accountId) ?? new Set<string>();
      for (const id of entry.emailIds) {
        if (id) set.add(id);
      }
      map.set(entry.accountId, set);
    }
    const result = new Map<string, string[]>();
    for (const [accountId, set] of map.entries()) {
      result.set(accountId, [...set]);
    }
    return result;
  }, [selectedMap]);

  return {
    selectedCount,
    groupedByAccount,
    isSelected,
    toggle,
    selectAll,
    clear,
  };
}

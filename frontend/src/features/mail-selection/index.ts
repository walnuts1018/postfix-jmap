import { useCallback, useMemo, useState } from "react";

export interface SelectedMailItem {
  accountId: string;
  emailId: string;
  threadId: string;
}

export function selectionKey(accountId: string, emailId: string): string {
  return `${accountId}::${emailId}`;
}

export function parseSelectionKey(key: string): { accountId: string; emailId: string } {
  const idx = key.indexOf("::");
  if (idx === -1) return { accountId: "", emailId: key };
  return { accountId: key.slice(0, idx), emailId: key.slice(idx + 2) };
}

export function useMailSelection() {
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());

  const toggle = useCallback((accountId: string, emailId: string) => {
    const key = selectionKey(accountId, emailId);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const selectAll = useCallback((items: Array<{ accountId: string; emailId: string }>) => {
    setSelectedKeys(new Set(items.map((i) => selectionKey(i.accountId, i.emailId))));
  }, []);

  const clear = useCallback(() => {
    setSelectedKeys(new Set());
  }, []);

  const isSelected = useCallback(
    (accountId: string, emailId: string) => selectedKeys.has(selectionKey(accountId, emailId)),
    [selectedKeys],
  );

  const selectedCount = selectedKeys.size;

  const groupedByAccount = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const key of selectedKeys) {
      const { accountId, emailId } = parseSelectionKey(key);
      if (!accountId || !emailId) continue;
      const arr = map.get(accountId) ?? [];
      arr.push(emailId);
      map.set(accountId, arr);
    }
    return map;
  }, [selectedKeys]);

  return {
    selectedKeys,
    selectedCount,
    groupedByAccount,
    isSelected,
    toggle,
    selectAll,
    clear,
  };
}

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  createBucketListItem,
  deleteBucketListItem,
  listBucketListItems,
  updateBucketListItem,
  type BucketItemStatus,
  type BucketListItem,
} from "../../features/bucket-list/api";

type Props = { idToken?: string; refreshKey: number };
type StatusFilter = "all" | BucketItemStatus;
const ink = "#48280E";
const edge = "#684016";
const orange = "#FFAB58";
const card = "#E09A4D";
const emptyItems: BucketListItem[] = [];

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Could not update your bucket list.";
}

export function BucketListScreen({ idToken, refreshKey }: Props) {
  const [listState, setListState] = useState<{ token: string; items: BucketListItem[] }>();
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [loadedToken, setLoadedToken] = useState<string>();
  const [reloadKey, setReloadKey] = useState(0);
  const [creating, setCreating] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string>();
  const [editingItemId, setEditingItemId] = useState<string>();
  const [editingTitle, setEditingTitle] = useState("");
  const [editingNotes, setEditingNotes] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string>();
  const [loadError, setLoadError] = useState<{ token: string; message: string }>();
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const loading = Boolean(idToken && loadedToken !== idToken);
  const items = idToken && listState?.token === idToken ? listState.items : emptyItems;

  useEffect(() => {
    if (!idToken) return;

    let active = true;
    void listBucketListItems(idToken)
      .then((result) => {
        if (active) {
          setListState({ token: idToken, items: result });
          setLoadError(undefined);
          setLoadedToken(idToken);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadError({ token: idToken, message: getErrorMessage(error) });
          setLoadedToken(idToken);
        }
      });

    return () => {
      active = false;
    };
  }, [idToken, refreshKey, reloadKey]);

  const hasCurrentList = Boolean(idToken && loadedToken === idToken && loadError?.token !== idToken);
  const visibleItems = useMemo(
    () => !hasCurrentList ? [] : filter === "all" ? items : items.filter((item) => item.status === filter),
    [filter, hasCurrentList, items],
  );

  async function addItem() {
    const cleanTitle = title.trim();
    const cleanNotes = notes.trim();
    if (!idToken || !cleanTitle || creating) return;

    setCreating(true);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const created = await createBucketListItem(idToken, {
        title: cleanTitle,
        ...(cleanNotes ? { notes: cleanNotes } : {}),
      });
      setListState((current) => ({
        token: idToken,
        items: [created, ...(current?.token === idToken ? current.items : [])],
      }));
      setLoadError(undefined);
      setLoadedToken(idToken);
      setTitle("");
      setNotes("");
      setStatusMessage("Added to your bucket list.");
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setCreating(false);
    }
  }

  async function toggleItem(item: BucketListItem) {
    if (!idToken || busyItemId) return;
    const status: BucketItemStatus = item.status === "open" ? "done" : "open";
    setBusyItemId(item.id);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const updated = await updateBucketListItem(idToken, item.id, { status });
      setListState((current) => current?.token === idToken
        ? { ...current, items: current.items.map((currentItem) => currentItem.id === item.id ? updated : currentItem) }
        : current);
      setStatusMessage(status === "done" ? "Marked as done." : "Moved back to open.");
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setBusyItemId(undefined);
    }
  }

  function startEditing(item: BucketListItem) {
    setEditingItemId(item.id);
    setEditingTitle(item.title);
    setEditingNotes(item.notes ?? "");
    setConfirmDeleteId(undefined);
  }

  function cancelEditing() {
    setEditingItemId(undefined);
    setEditingTitle("");
    setEditingNotes("");
  }

  function retryLoad() {
    setLoadError(undefined);
    setLoadedToken(undefined);
    setReloadKey((current) => current + 1);
  }

  async function saveEdit() {
    if (!idToken || !editingItemId || !editingTitle.trim() || busyItemId) return;
    setBusyItemId(editingItemId);
    setErrorMessage("");
    setStatusMessage("");
    try {
      const updated = await updateBucketListItem(idToken, editingItemId, {
        title: editingTitle.trim(),
        notes: editingNotes.trim(),
      });
      setListState((current) => current?.token === idToken
        ? { ...current, items: current.items.map((item) => item.id === updated.id ? updated : item) }
        : current);
      cancelEditing();
      setStatusMessage("Bucket-list item updated.");
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setBusyItemId(undefined);
    }
  }

  async function removeItem(item: BucketListItem) {
    if (!idToken || busyItemId) return;
    setBusyItemId(item.id);
    setErrorMessage("");
    setStatusMessage("");
    try {
      await deleteBucketListItem(idToken, item.id);
      setListState((current) => current?.token === idToken
        ? { ...current, items: current.items.filter((currentItem) => currentItem.id !== item.id) }
        : current);
      setConfirmDeleteId(undefined);
      setStatusMessage("Removed from your bucket list.");
    } catch (error) {
      setErrorMessage(getErrorMessage(error));
    } finally {
      setBusyItemId(undefined);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Bucket List</Text>
      <Text style={styles.intro}>Small wishes, big adventures, and things you hope to do.</Text>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Add a wish</Text>
        <TextInput
          accessibilityLabel="Bucket-list item title"
          value={title}
          onChangeText={setTitle}
          placeholder="What would you like to do?"
          placeholderTextColor="#755332"
          style={styles.input}
          maxLength={200}
          returnKeyType="next"
        />
        <TextInput
          accessibilityLabel="Optional notes"
          value={notes}
          onChangeText={setNotes}
          placeholder="Notes (optional)"
          placeholderTextColor="#755332"
          style={[styles.input, styles.notesInput]}
          maxLength={2000}
          multiline
          textAlignVertical="top"
        />
        <Pressable
          accessibilityRole="button"
          disabled={!title.trim() || creating || !idToken}
          onPress={() => void addItem()}
          style={({ pressed }) => [
            styles.primaryButton,
            (!title.trim() || creating || !idToken) && styles.buttonDisabled,
            pressed && styles.buttonPressed,
          ]}
        >
          <MaterialCommunityIcons name="plus" size={18} color="#FFF6EA" />
          <Text style={styles.primaryButtonText}>{creating ? "Adding…" : "Add to list"}</Text>
        </Pressable>
      </View>

      {!idToken ? <Text style={styles.error}>Sign in to your owner account to use the bucket list.</Text> : null}
      {idToken && loadError?.token === idToken ? (
        <View style={styles.loadError}>
          <Text accessibilityRole="alert" style={styles.error}>{loadError.message}</Text>
          <Pressable accessibilityRole="button" onPress={retryLoad} style={styles.actionButton}>
            <Text style={styles.actionText}>Try again</Text>
          </Pressable>
        </View>
      ) : null}
      {errorMessage ? <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text> : null}
      {statusMessage ? <Text accessibilityRole="summary" style={styles.status}>{statusMessage}</Text> : null}

      <View style={styles.listHeader}>
        <Text style={styles.sectionTitle}>Your wishes ({hasCurrentList ? items.length : 0})</Text>
        <View style={styles.filters}>
          {(["all", "open", "done"] as const).map((value) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: filter === value }}
              onPress={() => setFilter(value)}
              style={[styles.filterButton, filter === value && styles.filterSelected]}
            >
              <Text style={[styles.filterText, filter === value && styles.filterSelectedText]}>
                {value === "all" ? "All" : value === "open" ? "Open" : "Done"}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {loading ? <Text style={styles.helper}>Loading your list…</Text> : null}
      {!loading && hasCurrentList && visibleItems.length === 0 ? (
        <View style={styles.emptyCard}>
          <MaterialCommunityIcons name="format-list-checks" size={28} color="#8C5219" />
          <Text style={styles.emptyText}>
            {items.length === 0 ? "Your list is waiting for its first wish." : `No ${filter} items right now.`}
          </Text>
        </View>
      ) : null}

      {visibleItems.map((item) => {
        const busy = busyItemId === item.id;
        const confirmingDelete = confirmDeleteId === item.id;
        const editing = editingItemId === item.id;
        return (
          <View key={item.id} style={[styles.itemCard, item.status === "done" && styles.itemDone]}>
            {editing ? (
              <>
                <TextInput
                  accessibilityLabel="Edit bucket-list item title"
                  value={editingTitle}
                  onChangeText={setEditingTitle}
                  placeholder="What would you like to do?"
                  placeholderTextColor="#755332"
                  style={styles.input}
                  maxLength={200}
                />
                <TextInput
                  accessibilityLabel="Edit bucket-list item notes"
                  value={editingNotes}
                  onChangeText={setEditingNotes}
                  placeholder="Notes (optional)"
                  placeholderTextColor="#755332"
                  style={[styles.input, styles.notesInput]}
                  maxLength={2000}
                  multiline
                  textAlignVertical="top"
                />
                <View style={styles.actions}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={!editingTitle.trim() || busyItemId !== undefined}
                    onPress={() => void saveEdit()}
                    style={[styles.actionButton, (!editingTitle.trim() || busyItemId !== undefined) && styles.buttonDisabled]}
                  >
                    <Text style={styles.actionText}>{busy ? "Saving…" : "Save changes"}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={cancelEditing}
                    style={styles.actionButton}
                  >
                    <Text style={styles.actionText}>Cancel</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <View style={styles.itemHeading}>
                  <MaterialCommunityIcons
                    name={item.status === "done" ? "check-circle" : "circle-outline"}
                    size={21}
                    color={item.status === "done" ? "#285B2D" : "#8C5219"}
                  />
                  <Text style={[styles.itemTitle, item.status === "done" && styles.itemTitleDone]}>{item.title}</Text>
                </View>
                {item.notes ? <Text style={styles.notes}>{item.notes}</Text> : null}
                <Text style={styles.helper}>
                  {item.status === "done" && item.completedAt
                    ? `Completed ${new Date(item.completedAt).toLocaleDateString()}`
                    : `Added ${new Date(item.createdAt).toLocaleDateString()}`}
                </Text>
                {confirmingDelete ? (
                  <View style={styles.actions}>
                    <Text style={styles.confirmText}>Remove this item?</Text>
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() => void removeItem(item)}
                      style={[styles.actionButton, styles.deleteButton, busy && styles.buttonDisabled]}
                    >
                      <Text style={styles.deleteText}>{busy ? "Removing…" : "Confirm remove"}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() => setConfirmDeleteId(undefined)}
                      style={styles.actionButton}
                    >
                      <Text style={styles.actionText}>Cancel</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={styles.actions}>
                    <Pressable
                      accessibilityRole="button"
                      disabled={busyItemId !== undefined}
                      onPress={() => void toggleItem(item)}
                      style={[styles.actionButton, busy && styles.buttonDisabled]}
                    >
                      <Text style={styles.actionText}>{busy ? "Saving…" : item.status === "open" ? "Mark done" : "Reopen"}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      disabled={busyItemId !== undefined}
                      onPress={() => startEditing(item)}
                      style={styles.actionButton}
                    >
                      <Text style={styles.actionText}>Edit</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      disabled={busyItemId !== undefined}
                      onPress={() => setConfirmDeleteId(item.id)}
                      style={[styles.actionButton, styles.deleteButton]}
                    >
                      <Text style={styles.deleteText}>Remove</Text>
                    </Pressable>
                  </View>
                )}
              </>
            )}
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    width: "100%",
    maxWidth: 1120,
    alignSelf: "center",
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 106,
    gap: 10,
  },
  title: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 30, lineHeight: 38 },
  intro: { color: ink, fontFamily: "Georgia", fontSize: 13, lineHeight: 19 },
  card: { padding: 12, gap: 9, backgroundColor: card, borderWidth: 1, borderColor: edge, borderRadius: 10 },
  sectionTitle: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 16 },
  input: {
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: edge,
    borderRadius: 8,
    backgroundColor: "#FFD39D",
    color: ink,
    fontFamily: "Georgia",
    fontSize: 13,
  },
  notesInput: { minHeight: 76 },
  primaryButton: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: "#7A4514",
    borderRadius: 18,
    backgroundColor: "#A75905",
  },
  primaryButtonText: { color: "#FFF6EA", fontFamily: "EternitaDisplayBold", fontSize: 14 },
  buttonDisabled: { opacity: 0.55 },
  buttonPressed: { opacity: 0.8 },
  listHeader: { gap: 8, marginTop: 4 },
  loadError: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  filters: { flexDirection: "row", gap: 8 },
  filterButton: { minWidth: 52, alignItems: "center", paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: edge, borderRadius: 16, backgroundColor: "#EAA259" },
  filterSelected: { backgroundColor: "#995D1F" },
  filterText: { color: ink, fontFamily: "Georgia", fontSize: 12, fontWeight: "700" },
  filterSelectedText: { color: "#FFF4E4" },
  itemCard: { padding: 12, gap: 8, backgroundColor: card, borderWidth: 1, borderColor: edge, borderRadius: 10 },
  itemDone: { backgroundColor: "#D6A36B" },
  itemHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  itemTitle: { flex: 1, color: ink, fontFamily: "EternitaDisplayBold", fontSize: 16 },
  itemTitleDone: { textDecorationLine: "line-through", color: "#5B563D" },
  notes: { color: ink, fontFamily: "Georgia", fontSize: 13, lineHeight: 18 },
  helper: { color: "#755332", fontFamily: "Georgia", fontSize: 11 },
  actions: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
  actionButton: { minHeight: 32, justifyContent: "center", paddingHorizontal: 12, borderWidth: 1, borderColor: edge, borderRadius: 16, backgroundColor: orange },
  actionText: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 12 },
  deleteButton: { backgroundColor: "#EBD0B1", borderColor: "#9B442C" },
  deleteText: { color: "#7A281B", fontFamily: "EternitaDisplayBold", fontSize: 12 },
  confirmText: { width: "100%", color: "#7A281B", fontFamily: "Georgia", fontSize: 12, fontWeight: "700" },
  emptyCard: { minHeight: 100, alignItems: "center", justifyContent: "center", gap: 8, padding: 16, borderWidth: 1, borderColor: edge, borderRadius: 10, backgroundColor: "#E09A4D" },
  emptyText: { color: ink, fontFamily: "Georgia", fontSize: 13, textAlign: "center" },
  error: { color: "#8A2416", fontFamily: "Georgia", fontSize: 12, lineHeight: 17 },
  status: { color: "#285B2D", fontFamily: "Georgia", fontSize: 12 },
});

import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { listSharedBucketListItems, type BucketListItem } from "../../features/bucket-list/api";

type Props = { idToken: string; ownerUid: string; refreshKey: number };
type AccessState = "checking" | "private" | "shared";

const ink = "#3B1E08";
const muted = "#6B4728";
const accent = "#8C5219";
const edge = "#7B4A1A";
const card = "#FFCA8E";

export function AskerBucketListScreen({ idToken, ownerUid, refreshKey }: Props) {
  const [access, setAccess] = useState<AccessState>("checking");
  const [items, setItems] = useState<BucketListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return undefined;
      setLoading(true);
      setError("");
      return listSharedBucketListItems(idToken, ownerUid);
    }).then((result) => {
      if (!active || !result) return;
      setAccess(result.accessGranted ? "shared" : "private");
      setItems(result.accessGranted ? result.items : []);
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : "Could not load the shared bucket list.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [idToken, ownerUid, refreshKey, retryKey]);

  return <View style={styles.page}>
    <View style={styles.titleBlock}>
      <Text style={styles.title}>Bucket List</Text>
      <Text style={styles.subtitle}>Things the owner hopes to do</Text>
    </View>

    {loading && access === "checking" ? <ActivityIndicator color={accent} /> : null}
    {error ? <View style={styles.messageCard}>
      <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
      <Pressable onPress={() => setRetryKey((current) => current + 1)} style={styles.retryButton} accessibilityRole="button">
        <Text style={styles.retryText}>Try again</Text>
      </Pressable>
    </View> : null}

    {access === "private" ? <View style={styles.messageCard}>
      <MaterialCommunityIcons name="lock-outline" size={30} color={accent} />
      <Text style={styles.cardTitle}>Bucket lists are private</Text>
      <Text style={styles.copy}>The owner has not allowed you to view this list. Ask the owner to share it from Legacy Mode. If access is allowed later, refresh this screen to check again.</Text>
    </View> : null}

    {access === "shared" ? <>
      <View style={styles.noticeCard}>
        <MaterialCommunityIcons name="eye-outline" size={20} color={accent} />
        <Text style={styles.copy}>The owner chose to share this list with you. It is read-only; only the owner can make changes.</Text>
      </View>
      {items.length ? items.map((item) => (
        <View key={item.id} style={[styles.itemCard, item.status === "done" && styles.itemDone]}>
          <View style={styles.itemHeading}>
            <MaterialCommunityIcons name={item.status === "done" ? "check-circle" : "circle-outline"} size={21} color={item.status === "done" ? "#285B2D" : accent} />
            <Text style={[styles.itemTitle, item.status === "done" && styles.itemTitleDone]}>{item.title}</Text>
          </View>
          {item.notes ? <Text style={styles.copy}>{item.notes}</Text> : null}
          <Text style={styles.dateText}>
            {item.status === "done" && item.completedAt
              ? `Completed ${new Date(item.completedAt).toLocaleDateString()}`
              : `Added ${new Date(item.createdAt).toLocaleDateString()}`}
          </Text>
        </View>
      )) : <View style={styles.messageCard}>
        <MaterialCommunityIcons name="format-list-checks" size={28} color={accent} />
        <Text style={styles.cardTitle}>No shared wishes yet</Text>
        <Text style={styles.copy}>The owner has not added any bucket-list items.</Text>
      </View>}
    </> : null}
  </View>;
}

const styles = StyleSheet.create({
  page: { gap: 12, paddingBottom: 16 },
  titleBlock: { gap: 3 },
  title: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 32, lineHeight: 38 },
  subtitle: { color: muted, fontFamily: "Georgia", fontStyle: "italic", fontSize: 13 },
  messageCard: { alignItems: "center" as const, gap: 9, padding: 18, borderWidth: 1, borderColor: edge, borderRadius: 14, backgroundColor: card },
  noticeCard: { flexDirection: "row" as const, alignItems: "center" as const, gap: 9, padding: 12, borderWidth: 1, borderColor: edge, borderRadius: 12, backgroundColor: card },
  cardTitle: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 18, textAlign: "center" as const },
  copy: { color: ink, fontFamily: "Georgia", fontSize: 13, lineHeight: 19, textAlign: "center" as const },
  retryButton: { minHeight: 36, justifyContent: "center" as const, paddingHorizontal: 16, borderRadius: 18, backgroundColor: accent },
  retryText: { color: "#FFF7EA", fontFamily: "EternitaDisplayBold", fontSize: 13 },
  error: { color: "#7A1D12", textAlign: "center" as const, lineHeight: 18 },
  itemCard: { gap: 8, padding: 13, borderWidth: 1, borderColor: edge, borderRadius: 12, backgroundColor: card },
  itemDone: { backgroundColor: "#D6A36B" },
  itemHeading: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 },
  itemTitle: { flex: 1, color: ink, fontFamily: "EternitaDisplayBold", fontSize: 17 },
  itemTitleDone: { color: muted, textDecorationLine: "line-through" as const },
  dateText: { color: muted, fontFamily: "Georgia", fontSize: 11 },
});

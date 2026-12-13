import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AskerHomeScreen } from "../screens/asker/AskerHomeScreen";
import { getCurrentProfile } from "../features/account/api";
import { getFirebaseAuth, onIdTokenChanged, signOut } from "../features/account/firebase";
import { joinWithInvite } from "../features/people/api";

export default function AskerHomeRoute() {
  const router = useRouter();
  const [credentials, setCredentials] = useState<{ idToken: string; ownerUid: string }>();
  const [unlinkedRecipient, setUnlinkedRecipient] = useState<{ idToken: string; name: string }>();
  const [routeError, setRouteError] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [linkError, setLinkError] = useState("");
  const [isLinking, setIsLinking] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    try {
      unsubscribe = onIdTokenChanged(getFirebaseAuth(), async (user) => {
        if (!user) { router.replace("/sign-in"); return; }
        try {
          const idToken = await user.getIdToken();
          const profile = await getCurrentProfile(idToken);
          if (!active) return;
          if (profile.role === "owner") { router.replace("/owner"); return; }
          const ownerUid = profile.ownerUid ?? await AsyncStorage.getItem(`eternita:recipient-owner:${user.uid}`);
          if (!ownerUid) {
            if (profile.role === "recipient") {
              setUnlinkedRecipient({
                idToken,
                name: profile.name || user.displayName || "Asker",
              });
            } else {
              setRouteError("This account is not registered as an Asker. Sign out and use the invitation shared by the owner.");
            }
            return;
          }
          setCredentials({ idToken, ownerUid });
          setUnlinkedRecipient(undefined);
          setRouteError("");
        } catch (error) {
          if (active) setRouteError(error instanceof Error ? error.message : "Could not load your Asker profile.");
        }
      });
    } catch { router.replace("/sign-in"); }
    return () => { active = false; unsubscribe(); };
  }, [retryCount, router]);

  async function linkRecipientAccount() {
    if (!unlinkedRecipient || !inviteCode.trim()) return;
    setIsLinking(true);
    setLinkError("");
    try {
      await joinWithInvite(unlinkedRecipient.idToken, {
        code: inviteCode.trim().toUpperCase(),
        name: unlinkedRecipient.name,
      });
      const refreshedProfile = await getCurrentProfile(unlinkedRecipient.idToken);
      if (refreshedProfile.role !== "recipient" || !refreshedProfile.ownerUid) {
        throw new Error("The invitation was accepted, but the recipient profile could not be refreshed. Sign in again or contact the owner.");
      }
      setCredentials({ idToken: unlinkedRecipient.idToken, ownerUid: refreshedProfile.ownerUid });
      setUnlinkedRecipient(undefined);
    } catch (error) {
      setLinkError(error instanceof Error ? error.message : "Could not link this account. Check the invitation code and try again.");
    } finally {
      setIsLinking(false);
    }
  }

  if (!credentials && unlinkedRecipient) return <View style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 24, gap: 14, backgroundColor: "#F4A455" }}>
    <Text style={{ color: "#3B1E08", fontFamily: "EternitaDisplayBold", fontSize: 24 }}>Link your Asker account</Text>
    <Text style={{ maxWidth: 520, color: "#3B1E08", textAlign: "center", lineHeight: 21 }}>This account is not linked to an owner yet. Enter the invitation code shared by the owner.</Text>
    <TextInput
      value={inviteCode}
      onChangeText={setInviteCode}
      placeholder="Invitation code"
      autoCapitalize="characters"
      autoCorrect={false}
      maxLength={64}
      accessibilityLabel="Invitation code"
      style={{ width: "100%", maxWidth: 360, padding: 13, borderRadius: 12, borderWidth: 1, borderColor: "#684016", color: "#3B1E08", backgroundColor: "#FFF0DA" }}
    />
    {linkError ? <Text accessibilityRole="alert" style={{ maxWidth: 520, color: "#7A1D12", textAlign: "center" }}>{linkError}</Text> : null}
    <Pressable
      onPress={linkRecipientAccount}
      disabled={isLinking || !inviteCode.trim()}
      style={{ paddingHorizontal: 20, paddingVertical: 11, borderRadius: 20, backgroundColor: isLinking || !inviteCode.trim() ? "#9A754E" : "#A75905" }}
    >
      <Text style={{ color: "#FFF6EA", fontWeight: "700" }}>{isLinking ? "Linking..." : "Link account"}</Text>
    </Pressable>
    <Pressable onPress={async () => { await signOut(getFirebaseAuth()); router.replace("/sign-in"); }}><Text style={{ color: "#3B1E08", textDecorationLine: "underline" }}>Sign out</Text></Pressable>
  </View>;

  if (!credentials && routeError) return <View style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 24, gap: 14, backgroundColor: "#F4A455" }}>
    <Text style={{ color: "#3B1E08", fontFamily: "EternitaDisplayBold", fontSize: 24 }}>Could not open Asker</Text>
    <Text accessibilityRole="alert" style={{ maxWidth: 520, color: "#3B1E08", textAlign: "center", lineHeight: 21 }}>{routeError}</Text>
    <Pressable onPress={() => { setRouteError(""); setCredentials(undefined); setRetryCount((value) => value + 1); }} style={{ paddingHorizontal: 20, paddingVertical: 11, borderRadius: 20, backgroundColor: "#A75905" }}><Text style={{ color: "#FFF6EA", fontWeight: "700" }}>Retry</Text></Pressable>
    <Pressable onPress={async () => { await signOut(getFirebaseAuth()); router.replace("/sign-in"); }}><Text style={{ color: "#3B1E08", textDecorationLine: "underline" }}>Sign out</Text></Pressable>
  </View>;
  if (!credentials) return <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}><ActivityIndicator /></View>;
  return <AskerHomeScreen
    {...credentials}
    onSignOut={async () => { await signOut(getFirebaseAuth()); router.replace("/sign-in"); }}
    onNavigateToOwner={() => router.replace("/owner")}
    onOpenAssistant={() => router.push("/assistant")}
    onOpenProfile={() => router.push("/profile")}
  />;
}

import { MaterialCommunityIcons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import { ApiError } from "../../api/client";
import { getCurrentProfile } from "../../features/account/api";
import { createInvite, listPeople, setBucketListAccess, setDeathReporter, unregisterTrustedPerson, type Invite, type Person } from "../../features/people/api";
import {
  activateLegacyRequest,
  approveLegacyRequest,
  denyLegacyRequest,
  getActivePolicy,
  listOwnerLegacyRequests,
  savePolicy,
  type OwnerLegacyRequest,
} from "../../features/api-auxiliary";
import {
  createFinalWishes,
  createLetterOfWishes,
  listFinalWishes,
  listLettersOfWishes,
  freezeActivePolicy,
  getDeathTriggerStatus,
  publishFinalWishes,
  publishLetterOfWishes,
  type FinalWishes,
  type LetterOfWishes,
} from "../../features/legacy/api";
import type { DiaryEntryItem } from "./OwnerHomeScreen";

type Props = { entries: DiaryEntryItem[]; idToken?: string; ownerUid?: string; refreshKey: number };
type AccessLevel = "EXISTENCE" | "SUMMARY" | "READ" | "HIDE";
const ink = "#48280E";
const border = "#684016";
const orange = "#FFAB58";
const card = "#E09A4D";

export function LegacyModeScreen({ entries, idToken, ownerUid, refreshKey }: Props) {
  const { width } = useWindowDimensions();
  const compact = width < 600;
  const [people, setPeople] = useState<Person[]>([]);
  const [peopleLoading, setPeopleLoading] = useState(true);
  const [peopleError, setPeopleError] = useState("");
  const [accessRequests, setAccessRequests] = useState<OwnerLegacyRequest[]>([]);
  const [pendingInvite, setPendingInvite] = useState<Invite>();
  const [letters, setLetters] = useState<LetterOfWishes[]>([]);
  const [finalWishes, setFinalWishes] = useState<FinalWishes[]>([]);
  const [policy, setPolicy] = useState("");
  const [policyId, setPolicyId] = useState<string>();
  const [defaultWritingMode, setDefaultWritingMode] = useState("verbatim");
  const [policySyntax, setPolicySyntax] = useState<{ line: number; column: number; expected?: string }>();
  const [serverFrozen, setServerFrozen] = useState(false);
  const [deathTriggerState, setDeathTriggerState] = useState<"none" | "pending" | "confirmed">("none");

  const [expanded, setExpanded] = useState(false);
  const [frozenDemo, setFrozenDemo] = useState(false);
  const [facts, setFacts] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [policyBusy, setPolicyBusy] = useState(false);
  const [confirmFreeze, setConfirmFreeze] = useState(false);
  const [showWish, setShowWish] = useState(false);
  const [wishType, setWishType] = useState<"LETTEROFWISHES" | "FINALWISHES">("LETTEROFWISHES");
  const [showRegister, setShowRegister] = useState(false);
  const [removePerson, setRemovePerson] = useState<Person>();
  const [unregisterPerson, setUnregisterPerson] = useState<Person>();
  const [inviteName, setInviteName] = useState("");
  const [inviteHandle, setInviteHandle] = useState("");
  const [inviteCanReportDeath, setInviteCanReportDeath] = useState(false);
  const [title, setTitle] = useState("");
  const [wish, setWish] = useState("");
  const [releaseDate, setReleaseDate] = useState("");
  const [showCalendar, setShowCalendar] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  });
  const [recipientId, setRecipientId] = useState("");
  const [publishItem, setPublishItem] = useState<LetterOfWishes | FinalWishes>();
  const [ack, setAck] = useState(false);
  const [accessPerson, setAccessPerson] = useState<Person>();
  const [levels, setLevels] = useState<Record<string, AccessLevel>>({});
  const visiblePendingInvite = pendingInvite && !people.some((person) => person.handle === pendingInvite.handle) ? pendingInvite : undefined;
  const registeredSecondUserCount = people.length;
  const [calendarYear, calendarMonthNumber] = calendarMonth.split("-").map(Number);
  const calendarDateCount = new Date(calendarYear, calendarMonthNumber, 0).getDate();
  const calendarStartOffset = new Date(calendarYear, calendarMonthNumber - 1, 1).getDay();
  const calendarCells = [...Array(calendarStartOffset).fill(null), ...Array.from({ length: calendarDateCount }, (_, index) => index + 1)];
  const selectedRecipient = people.find((person) => person.uid === recipientId);

  function changeCalendarMonth(amount: number) {
    const next = new Date(calendarYear, calendarMonthNumber - 1 + amount, 1);
    setCalendarMonth(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}`);
  }

  function chooseReleaseDate(day: number) {
    setReleaseDate(`${calendarMonth}-${String(day).padStart(2, "0")}`);
    setShowCalendar(false);
  }

  useEffect(() => {
    if (!idToken) return;
    let current = true;
    void Promise.allSettled([
      listPeople(idToken),
      getActivePolicy(idToken),
      listLettersOfWishes(idToken),
      listFinalWishes(idToken),
      getCurrentProfile(idToken),
    ]).then(async ([peopleResult, policyResult, lettersResult, finalWishesResult, profileResult]) => {
      if (!current) return;
      const failures: string[] = [];
      if (peopleResult.status === "fulfilled") {
        setPeople(peopleResult.value.people);
        setPeopleError("");
      } else {
        const error = getLegacyErrorMessage(peopleResult.reason, "load trusted people");
        setPeopleError(error);
        failures.push(error);
      }
      if (lettersResult.status === "fulfilled") setLetters(lettersResult.value);
      else failures.push(getLegacyErrorMessage(lettersResult.reason, "load letters"));
      if (finalWishesResult.status === "fulfilled") setFinalWishes(finalWishesResult.value);
      else failures.push(getLegacyErrorMessage(finalWishesResult.reason, "load final wishes"));

      const activePolicy = policyResult.status === "fulfilled" ? policyResult.value : undefined;
      if (policyResult.status === "rejected") failures.push(getLegacyErrorMessage(policyResult.reason, "load policy"));
      if (profileResult.status === "fulfilled") {
        setServerFrozen(profileResult.value.deceased === true || activePolicy?.status === "frozen");
        setDeathTriggerState(profileResult.value.deathReportState ?? "none");
      } else {
        failures.push(getLegacyErrorMessage(profileResult.reason, "load owner status"));
      }

      if (activePolicy) {
        setPolicy(activePolicy.policyText);
        setPolicyId(activePolicy.policyId);
        setFacts(JSON.stringify(activePolicy.compiledFacts ?? "", null, 2));
        setDefaultWritingMode(activePolicy.compiledPolicy?.defaultMode ?? "verbatim");
        if (ownerUid) void AsyncStorage.setItem(`eternita:policy-cache:${ownerUid}`, JSON.stringify(activePolicy)).catch(() => undefined);
      } else if (ownerUid) {
        try {
          const cachedPolicy = await AsyncStorage.getItem(`eternita:policy-cache:${ownerUid}`);
          if (current && cachedPolicy) {
            const saved = JSON.parse(cachedPolicy) as {
              policyId?: string;
              policyText?: string;
              compiledFacts?: unknown;
              compiledPolicy?: { defaultMode?: string };
              status?: string;
            };
            const profileDeceased = profileResult.status === "fulfilled" && profileResult.value.deceased === true;
            if (profileDeceased || saved.status === "frozen") {
              if (saved.policyText) setPolicy(saved.policyText);
              if (saved.policyId) setPolicyId(saved.policyId);
              setFacts(JSON.stringify(saved.compiledFacts ?? "", null, 2));
              setDefaultWritingMode(saved.compiledPolicy?.defaultMode ?? "verbatim");
            }
          }
        } catch {
          if (current) failures.push("Could not load the saved policy.");
        }
      }
      if (current) {
        setMessage(failures[0] ?? "");
        setPeopleLoading(false);
      }
    });
    return () => { current = false; };
  }, [idToken, ownerUid, refreshKey]);

  useEffect(() => {
    if (!idToken || deathTriggerState !== "pending") return;
    const interval = setInterval(() => {
      void getDeathTriggerStatus(idToken).then(async (status) => {
        setDeathTriggerState(status.state);
        if (status.state === "confirmed") {
          const policyStatus = await getActivePolicy(idToken);
          setServerFrozen(true);
          if (policyStatus) {
            setPolicyId(policyStatus.policyId);
            setDefaultWritingMode(policyStatus.compiledPolicy?.defaultMode ?? "verbatim");
            setFacts(JSON.stringify(policyStatus.compiledFacts ?? "", null, 2));
          }
          setMessage("Simulated death trigger confirmed. Policy status has been refreshed and is read-only.");
        }
      }).catch((error: unknown) => {
        setMessage(getLegacyErrorMessage(error, "refresh death-trigger status"));
      });
    }, 5_000);
    return () => clearInterval(interval);
  }, [deathTriggerState, idToken, refreshKey]);

  useEffect(() => {
    if (!ownerUid) return;
    let current = true;
    const key = `eternita:pending-invite:${ownerUid}`;
    void AsyncStorage.getItem(key).then((stored) => {
      if (!current || !stored) return;
      const invite = JSON.parse(stored) as Invite;
      if (invite.expiresAt && Date.parse(invite.expiresAt) <= Date.now()) {
        void AsyncStorage.removeItem(key);
        return;
      }
      setPendingInvite(invite);
    }).catch(() => undefined);
    return () => { current = false; };
  }, [ownerUid]);

  useEffect(() => {
    if (!ownerUid || !pendingInvite || !people.some((person) => person.handle === pendingInvite.handle)) return;
    void AsyncStorage.removeItem(`eternita:pending-invite:${ownerUid}`).catch(() => undefined);
  }, [ownerUid, pendingInvite, people]);

  useEffect(() => {
    if (!idToken) return;
    const refreshPeople = () => {
      void listPeople(idToken)
        .then((result) => setPeople(result.people))
        .catch((error: unknown) => setMessage(getLegacyErrorMessage(error, "refresh trusted people")));
      void listOwnerLegacyRequests(idToken)
        .then(setAccessRequests)
        .catch((error: unknown) => setMessage(getLegacyErrorMessage(error, "refresh access requests")));
    };
    refreshPeople();
    const interval = setInterval(refreshPeople, 8000);
    return () => clearInterval(interval);
  }, [idToken, refreshKey]);

  const tags = useMemo(() => [...new Set(entries.flatMap((entry) => entry.tags ?? []).filter((tag) => /^[a-z][a-z0-9_]{0,30}$/.test(tag)))], [entries]);

  async function changeLegacyRequestStatus(requestId: string, action: "approve" | "deny" | "activate") {
    if (!idToken) return setMessage("Sign in to the owner account to manage access requests.");
    setBusy(true);
    setMessage("");
    try {
      const result = action === "approve"
        ? await approveLegacyRequest(idToken, requestId)
        : action === "deny"
          ? await denyLegacyRequest(idToken, requestId)
          : await activateLegacyRequest(idToken, requestId);
      setAccessRequests((current) => current.map((request) =>
        request.requestId === requestId ? { ...request, status: result.status } : request,
      ));
      setMessage(action === "approve"
        ? "Access request approved. Preauthorize it to release access only after the death trigger is confirmed."
        : action === "deny"
          ? "Access request denied."
          : "Post-death access preauthorized. The beneficiary remains locked out until the death trigger is confirmed.");
    } catch (error) {
      setMessage(getLegacyErrorMessage(error, `${action} access request`));
    } finally {
      setBusy(false);
    }
  }

  async function toggleDeathReporter(person: Person) {
    if (!idToken) return setMessage("Sign in to the owner account to change death-report permissions.");
    setBusy(true);
    setMessage("");
    try {
      const result = await setDeathReporter(idToken, person.uid, !person.canReportDeath);
      setPeople((current) => current.map((item) => item.uid === person.uid
        ? { ...item, canReportDeath: result.canReportDeath }
        : item));
      setMessage(result.canReportDeath
        ? `${person.name} can now submit the simulated death report. This does not grant diary access.`
        : `${person.name} can no longer submit the simulated death report.`);
    } catch (error) {
      setMessage(getLegacyErrorMessage(error, "change death-report permission"));
    } finally {
      setBusy(false);
    }
  }

  async function toggleBucketListAccess(person: Person) {
    if (!idToken) return setMessage("Sign in to manage bucket-list access.");
    setBusy(true);
    setMessage("");
    try {
      const result = await setBucketListAccess(idToken, person.uid, !person.canViewBucketList);
      setPeople((current) => current.map((item) => item.uid === person.uid
        ? { ...item, canViewBucketList: result.canViewBucketList }
        : item));
      setMessage(result.canViewBucketList
        ? `${person.name} can now view your bucket list. They cannot edit it.`
        : `${person.name} can no longer view your bucket list.`);
    } catch (error) {
      setMessage(getLegacyErrorMessage(error, "change bucket-list access"));
    } finally {
      setBusy(false);
    }
  }

  async function compilePolicy() {
    if (!idToken) return setMessage("Sign in to save the access policy.");
    if (frozenDemo || serverFrozen) return setMessage("The policy is frozen after the death trigger and can no longer be changed.");
    setPolicyBusy(true); setMessage("");
    setPolicySyntax(undefined);
    try {
      const result = await savePolicy(idToken, policy, policyId);

      setFacts(JSON.stringify(result.compiledFacts ?? "", null, 2));
      setPolicyId(result.policyId);
      setDefaultWritingMode(result.compiledPolicy?.defaultMode ?? getCompiledDefaultWritingMode(result.compiledFacts));
      setServerFrozen(result.status === "frozen");
      if (ownerUid) void AsyncStorage.setItem(`eternita:policy-cache:${ownerUid}`, JSON.stringify({ ...result, policyText: policy })).catch(() => undefined);
      setMessage("Policy compiled and saved.");
    } catch (error) {
      if (error instanceof ApiError && error.code === "POLICY_SYNTAX_ERROR" && error.line && error.column) {
        setPolicySyntax({ line: error.line, column: error.column, expected: error.expected });
        setMessage(`PolicySyntaxError · line ${error.line}, column ${error.column}${error.expected ? ` · expected ${error.expected}` : ""}`);
      } else setMessage(getLegacyErrorMessage(error, "save policy"));
    }
    finally { setPolicyBusy(false); }
  }

  async function freezePolicy() {
    if (!idToken || !policyId) return;
    setPolicyBusy(true);
    setMessage("");
    try {
      const currentPolicy = await getActivePolicy(idToken);
      if (!currentPolicy || currentPolicy.policyId !== policyId) {
        throw new Error("The active policy changed. Reload the policy before freezing it.");
      }
      const frozen = await freezeActivePolicy(idToken, policyId);
      setServerFrozen(frozen.status === "frozen");
      setPolicyId(frozen.policyId);
      setDefaultWritingMode(currentPolicy.compiledPolicy?.defaultMode ?? "verbatim");
      setFacts(JSON.stringify(currentPolicy.compiledFacts ?? "", null, 2));
      setConfirmFreeze(false);
      setMessage("Policy frozen. Editing is now disabled.");
      if (ownerUid) {
        try {
          await AsyncStorage.setItem(`eternita:policy-cache:${ownerUid}`, JSON.stringify({
            ...currentPolicy,
            status: "frozen",
          }));
        } catch {
          setMessage("Policy is frozen, but its local display cache could not be updated. Reload from the server to restore it.");
        }
      }
    } catch (error) {
      setMessage(getLegacyErrorMessage(error, "freeze policy"));
    } finally {
      setPolicyBusy(false);
    }
  }

  function makePersonPolicy(person: Person) {
    const personName = toPolicyIdentifier(person.handle);
    const statements = tags.map((tag) => {
      const access = levels[tag] ?? "SUMMARY";
      if (access === "HIDE") return "  may not see existence of entries tagged " + tag;
      if (access === "READ") return "  may read full of entries tagged " + tag;
      if (access === "EXISTENCE") return "  may see existence of entries tagged " + tag;
      return "  may read summary of entries tagged " + tag;
    });
    if (!statements.length) statements.push("  may see existence of entries mentioning " + personName);
    statements.push("  default writing mode lightfix");
    const block = "protocol " + personName + ":\n" + statements.join("\n");
    const oldBlocks = policy.match(/protocol\s+[a-z][a-z0-9_]{0,30}\s*:[\s\S]*?(?=\n\s*protocol\s+[a-z][a-z0-9_]{0,30}\s*:|$)/gi) ?? [];
    const keep = oldBlocks.filter((item) => !new RegExp("^protocol\\s+" + personName + "\\s*:", "i").test(item.trim()));
    return [...keep, block].join("\n\n");
  }

  function removePersonPolicy(person: Person) {
    const personName = toPolicyIdentifier(person.handle);
    const blocks = policy.match(/protocol\s+[a-z][a-z0-9_]{0,30}\s*:[\s\S]*?(?=\n\s*protocol\s+[a-z][a-z0-9_]{0,30}\s*:|$)/gi) ?? [];
    const remaining = blocks
      .filter((block) => !new RegExp("^protocol\\s+" + personName + "\\s*:", "i").test(block.trim()))
      .join("\n\n");
    return remaining || `protocol ${personName}:\n  default writing mode lightfix`;
  }

  function getCurrentAccessLevels(person: Person) {
    const protocol = getPolicyRulesForPerson(policy, person);
    const current: Record<string, AccessLevel> = {};
    const tagRule = /^may\s+(not\s+)?(see|read)\s+(existence|summary|full)\s+of\s+entries\s+tagged\s+([a-z][a-z0-9_]{0,30})$/i;
    for (const tag of tags) {
      const matches = protocol
        .map((rule) => tagRule.exec(rule))
        .filter((result) => result?.[4]?.toLowerCase() === tag);
      const match = matches.find((result) => Boolean(result?.[1])) ?? matches[0];
      if (!match) {
        current[tag] = protocol.length ? "HIDE" : "SUMMARY";
        continue;
      }
      const [, denied, , kind] = match;
      current[tag] = denied
        ? "HIDE"
        : kind.toLowerCase() === "existence"
          ? "EXISTENCE"
          : kind.toLowerCase() === "full"
            ? "READ"
            : "SUMMARY";
    }
    return current;
  }

  async function saveAccess() {
    if (serverFrozen) return setMessage("The policy is read-only after the death trigger.");
    if (!idToken || !accessPerson) return;
    setPolicyBusy(true);
    try {
      const nextPolicy = makePersonPolicy(accessPerson);
      const result = await savePolicy(idToken, nextPolicy, policyId);
      setPolicy(nextPolicy); setFacts(JSON.stringify(result.compiledFacts ?? "", null, 2));
      setPolicyId(result.policyId);
      setDefaultWritingMode(result.compiledPolicy?.defaultMode ?? getCompiledDefaultWritingMode(result.compiledFacts));
      if (ownerUid) void AsyncStorage.setItem(`eternita:policy-cache:${ownerUid}`, JSON.stringify({ ...result, policyText: nextPolicy })).catch(() => undefined);
      setAccessPerson(undefined); setMessage("Access rules saved and compiled.");
    } catch (error) { setMessage(getLegacyErrorMessage(error, "save access rules")); }
    finally { setPolicyBusy(false); }
  }

  async function confirmRemoveAccess() {
    if (serverFrozen) return setMessage("The policy is read-only after the death trigger.");
    if (!idToken || !removePerson) return;
    setPolicyBusy(true);
    setMessage("");
    try {
      const nextPolicy = removePersonPolicy(removePerson);
      if (nextPolicy === policy) {
        setMessage(`${removePerson.name} has no saved policy access to remove.`);
        setRemovePerson(undefined);
        return;
      }
      const result = await savePolicy(idToken, nextPolicy, policyId);
      setPolicy(nextPolicy);
      setFacts(JSON.stringify(result.compiledFacts ?? "", null, 2));
      setPolicyId(result.policyId);
      setDefaultWritingMode(result.compiledPolicy?.defaultMode ?? getCompiledDefaultWritingMode(result.compiledFacts));
      if (ownerUid) void AsyncStorage.setItem(`eternita:policy-cache:${ownerUid}`, JSON.stringify({ ...result, policyText: nextPolicy })).catch(() => undefined);
      setRemovePerson(undefined);
      setMessage(`Removed ${removePerson.name}'s access rules. Their account remains registered.`);
    } catch (error) {
      setMessage(getLegacyErrorMessage(error, "remove access"));
    } finally {
      setPolicyBusy(false);
    }
  }

  async function confirmUnregisterPerson() {
    if (serverFrozen) return setMessage("The policy is read-only after the death trigger.");
    const person = unregisterPerson;
    if (!idToken || !person) return;
    setPolicyBusy(true);
    setMessage("");
    try {
      const result = await unregisterTrustedPerson(idToken, person.uid);
      setPeople((current) => current.filter((registeredPerson) => registeredPerson.uid !== person.uid));
      if (result.policyText !== undefined) setPolicy(result.policyText);
      if (result.compiledFacts !== undefined) setFacts(JSON.stringify(result.compiledFacts, null, 2));
      if (result.compiledFacts !== undefined) setDefaultWritingMode(getCompiledDefaultWritingMode(result.compiledFacts));
      if (result.policyId !== undefined) setPolicyId(result.policyId ?? undefined);
      let cleanupWarning = "";
      if (ownerUid && result.policyId === null) {
        try {
          await AsyncStorage.removeItem(`eternita:policy-cache:${ownerUid}`);
        } catch {
          cleanupWarning = " The saved local policy cache could not be cleared.";
        }
      } else if (ownerUid && result.policyText !== undefined && result.policyId) {
        try {
          await AsyncStorage.setItem(`eternita:policy-cache:${ownerUid}`, JSON.stringify({
            policyId: result.policyId,
            policyText: result.policyText,
            compiledFacts: result.compiledFacts,
            status: "active",
          }));
        } catch {
          cleanupWarning = " The saved local policy cache could not be updated.";
        }
      }
      if (ownerUid && pendingInvite?.handle === person.handle) {
        setPendingInvite(undefined);
        try {
          await AsyncStorage.removeItem(`eternita:pending-invite:${ownerUid}`);
        } catch {
          cleanupWarning += " The saved local invitation could not be cleared; it is revoked on the server.";
        }
      }
      setUnregisterPerson(undefined);
      setMessage(`${person.name} is unregistered from this owner. Their account was not deleted.${cleanupWarning}`);
    } catch (error) {
      setMessage(getLegacyErrorMessage(error, "unregister trusted person"));
    } finally {
      setPolicyBusy(false);
    }
  }

  async function saveWish() {
    if (!idToken) return setMessage("Sign in to the owner account before saving this message.");
    if (!recipientId || !selectedRecipient) return setMessage(people.length
      ? "Tap a trusted person's name to choose who may read this letter."
      : "Register a trusted person before saving this letter.");
    if (!title.trim() || !wish.trim()) return setMessage("Complete the title and message before saving.");
    if (wishType === "LETTEROFWISHES" && releaseDate && !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) return setMessage("Enter the release date as YYYY-MM-DD.");
    setBusy(true); setMessage("");
    try {
      const input = {
        title: title.trim(),
        content: wish.trim(),
        recipientIds: [recipientId],
        people: [toPolicyIdentifier(selectedRecipient.handle)],
      };
      if (wishType === "FINALWISHES") {
        await createFinalWishes(idToken, input);
        setFinalWishes(await listFinalWishes(idToken));
      } else {
        await createLetterOfWishes(idToken, { ...input, ...(releaseDate ? { releaseDate } : {}) });
        setLetters(await listLettersOfWishes(idToken));
      }
      setShowWish(false); setTitle(""); setWish(""); setReleaseDate(""); setWishType("LETTEROFWISHES");
      setMessage(wishType === "FINALWISHES"
        ? "Final Wishes saved as a sealed draft. They can only be released after the death trigger is confirmed."
        : "Message saved as a draft. Publish it when you are ready.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save the message."); }
    finally { setBusy(false); }
  }

  async function registerPerson() {
    if (!idToken) return setMessage("Sign in to the owner account before creating an invite.");
    const handle = inviteHandle.trim().replace(/^@/, "").toLowerCase();
    if (!inviteName.trim() || !handle) return setMessage("Enter the trusted person's name and handle.");
    if (!/^[a-z][a-z0-9_]{0,30}$/.test(handle)) return setMessage("Use a lowercase handle starting with a letter, with up to 31 letters, numbers, or underscores. Use this same handle in their policy.");
    setBusy(true); setMessage("");
    try {
      const invite = await createInvite(idToken, { name: inviteName.trim(), handle, canReportDeath: inviteCanReportDeath });
      setPendingInvite(invite);
      if (ownerUid) void AsyncStorage.setItem(`eternita:pending-invite:${ownerUid}`, JSON.stringify(invite)).catch(() => undefined);
      setShowRegister(false);
      setMessage("Invite created. Share the code; once the Asker joins, use Edit access to create or update their policy.");
      setInviteName(""); setInviteHandle(""); setInviteCanReportDeath(false);
    } catch (error) { setMessage(getLegacyErrorMessage(error, "create invite")); }
    finally { setBusy(false); }
  }

  async function publishWish() {
    if (!idToken || !publishItem || !ack) return;
    setBusy(true);
    try {
      if (publishItem.itemType === "FINALWISHES") {
        await publishFinalWishes(idToken, publishItem.itemId, publishItem.disclaimerVersion);
        setFinalWishes(await listFinalWishes(idToken));
        setMessage("Final Wishes published and sealed until confirmed death and permitted access.");
      } else {
        await publishLetterOfWishes(idToken, publishItem.itemId, publishItem.disclaimerVersion);
        setLetters(await listLettersOfWishes(idToken));
        setMessage("Letter of Wishes published.");
      }
      setPublishItem(undefined); setAck(false);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not publish this letter."); }
    finally { setBusy(false); }
  }

  return <ScrollView contentContainerStyle={[styles.content, compact && styles.contentCompact]} keyboardShouldPersistTaps="handled">
    <Text style={[styles.title, compact && styles.titleCompact]}>Legacy Mode</Text>
    {serverFrozen ? <Text accessibilityRole="alert" style={styles.message}>The policy is frozen or the death trigger is confirmed. Editing access and registering trusted people are disabled.</Text> : null}
    {visiblePendingInvite && people.length ? <View style={styles.inviteNotice}><Text style={styles.body}>Invitation ready for {visiblePendingInvite.name} ({visiblePendingInvite.handle}). Share this code so they can create an Asker account and join. Diary access stays locked until the death trigger is confirmed.</Text><Text selectable style={styles.inviteCode}>Invite code: {visiblePendingInvite.code}</Text><Text style={styles.personRule}>{visiblePendingInvite.canReportDeath ? "This person is designated to submit the simulated death report; reporting does not grant diary access." : "This person is not designated to submit the death report."}</Text></View> : null}
    {accessRequests.some((request) => request.status === "pending" || request.status === "approved") ? <>
      <Text style={styles.sectionTitle}>Access Requests</Text>
      {accessRequests.filter((request) => request.status === "pending" || request.status === "approved").map((request) => {
        const requester = people.find((person) => person.uid === request.requesterUid);
        return <View key={request.requestId} style={styles.personCard}>
          <View style={styles.personHeading}>
            <View style={{ flex: 1 }}>
              <Text style={styles.personName}>{requester?.name ?? "Asker"}</Text>
              <Text style={styles.body}>{requester?.handle ?? "Access request"}</Text>
            </View>
            <Text style={styles.badge}>{request.status.toUpperCase()}</Text>
          </View>
          {request.status === "pending" ? <View style={styles.actionRow}>
            <Pressable disabled={busy || serverFrozen} onPress={() => changeLegacyRequestStatus(request.requestId, "approve")} style={[styles.smallAction, (busy || serverFrozen) && styles.disabled]}><Text style={styles.actionText}>Approve</Text></Pressable>
            <Pressable disabled={busy || serverFrozen} onPress={() => changeLegacyRequestStatus(request.requestId, "deny")} style={[styles.smallAction, styles.removeAction, (busy || serverFrozen) && styles.disabled]}><Text style={styles.actionText}>Deny</Text></Pressable>
          </View> : <View style={styles.actionRow}>
            <Pressable disabled={busy || serverFrozen} onPress={() => changeLegacyRequestStatus(request.requestId, "activate")} style={[styles.smallAction, (busy || serverFrozen) && styles.disabled]}><Text style={styles.actionText}>Preauthorize after death</Text></Pressable>
          </View>}
        </View>;
      })}
    </> : null}
    <Text style={styles.sectionTitle}>Second User: {registeredSecondUserCount || (visiblePendingInvite ? 1 : "None")}</Text>
    {peopleLoading ? <Text style={styles.body}>Loading trusted people…</Text> : null}
    {peopleError ? <Text accessibilityRole="alert" style={styles.message}>{peopleError}</Text> : null}
    {people.length ? people.map((person) => {
      const accessRules = getPolicyRulesForPerson(policy, person);
      const recipientLetters = letters.filter((letter) => letter.recipientIds?.includes(person.uid));
      const recipientFinalWishes = finalWishes.filter((item) => item.recipientIds?.includes(person.uid));
      const recipientItems = [...recipientLetters, ...recipientFinalWishes];
      return <View key={person.uid} style={[styles.personCard, styles.registeredPersonCard]}>
        <View style={styles.personHeading}>
          <View style={{ flex: 1 }}>
            <Text style={styles.personName}>{person.name}</Text>
            <Text style={styles.body}>Trusted person: {person.handle}{person.canReportDeath ? " · designated death reporter" : ""}</Text>
          </View>
          <Text style={styles.badge}>REGISTERED</Text>
        </View>
        <View style={styles.personDetails}>
          {accessRules.length ? accessRules.map((rule, index) => <Text key={`${person.uid}-rule-${index}`} style={styles.personRule}>•  {rule}</Text>) : <Text style={styles.personRule}>•  No access rules are saved for this person yet.</Text>}
          {recipientItems.map((item) => <Text key={item.itemId} style={styles.personRule}>•  {item.itemType === "FINALWISHES" ? "Final Wishes" : "Letter"} “{item.title}” {item.itemType === "FINALWISHES" ? (item.isDraft === false ? "is sealed until confirmed death" : "is a draft") : item.releaseDate ? `opens on ${item.releaseDate}` : item.isDraft === false ? "is published" : "is a draft"}</Text>)}
          <Pressable
            onPress={() => void toggleBucketListAccess(person)}
            disabled={serverFrozen || busy}
            style={[styles.ackRow, (serverFrozen || busy) && styles.disabled]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: person.canViewBucketList === true, disabled: serverFrozen || busy }}
          >
            <MaterialCommunityIcons name={person.canViewBucketList ? "checkbox-marked" : "checkbox-blank-outline"} size={19} color={ink} />
            <Text style={styles.personRule}>Allow this person to view your bucket list (read-only)</Text>
          </Pressable>
        </View>
        <View style={styles.actionRow}>
          <Pressable accessibilityRole="button" hitSlop={6} disabled={serverFrozen || policyBusy} style={[styles.smallAction, styles.editAccessAction, (serverFrozen || policyBusy) && styles.disabled]} onPress={() => { setAccessPerson(person); setLevels(getCurrentAccessLevels(person)); }}><Text style={styles.actionText}>Edit access</Text></Pressable>
          <Pressable disabled={serverFrozen || busy} style={[styles.smallAction, (serverFrozen || busy) && styles.disabled]} onPress={() => void toggleDeathReporter(person)}><Text style={styles.actionText}>{person.canReportDeath ? "Remove reporter" : "Allow death report"}</Text></Pressable>
          <Pressable disabled={serverFrozen || policyBusy} style={[styles.smallAction, styles.removeAction, (serverFrozen || policyBusy) && styles.disabled]} onPress={() => setRemovePerson(person)}><Text style={styles.actionText}>Remove access</Text></Pressable>
          <Pressable disabled={serverFrozen || policyBusy} style={[styles.smallAction, styles.unregisterAction, (serverFrozen || policyBusy) && styles.disabled]} onPress={() => setUnregisterPerson(person)}><Text style={styles.actionText}>Unregister</Text></Pressable>
        </View>
      </View>;
    }) : visiblePendingInvite ? <View style={styles.personCard}>
      <View style={styles.personHeading}>
        <View style={{ flex: 1 }}><Text style={styles.personName}>{visiblePendingInvite.name}</Text><Text style={styles.body}>{visiblePendingInvite.handle}</Text></View>
        <Text style={styles.badge}>INVITED</Text>
      </View>
      <Text style={styles.inviteCode}>Invite code: {visiblePendingInvite.code}</Text>
      <Text style={styles.personRule}>{visiblePendingInvite.canReportDeath ? "Designated death reporter" : "Not designated to report death"} · diary access remains locked until confirmation.</Text>
      <Text style={styles.body}>The Asker enters this code when creating their account.</Text>
    </View> : <View style={styles.emptySecondUser}><Text style={styles.emptyCopy}>No one is registered yet. Nobody can see anything.</Text></View>}
    <Pressable disabled={serverFrozen} style={[styles.registerButton, serverFrozen && styles.disabled]} onPress={() => { setShowRegister(true); setMessage(""); }}><Text style={styles.primaryText}>+ Register Second User</Text></Pressable>
    <Text style={styles.sectionTitle}>How to register someone Safely</Text>
    <View style={styles.infoCard}><Text style={styles.body}>• Pick someone you trust and say how they are related. Eternita suggests a starting access level.{"\n"}• Start with the least access. You can add more before the death trigger.{"\n"}• Prefer summaries over full reads for sensitive topics.{"\n"}• Use release dates for letters, so they open only when you choose.{"\n"}• Add deny rules for private topics. Deny always beats allow.{"\n"}• After the death trigger the policy is frozen and they can only read, never edit.</Text></View>
    <Text style={styles.sectionTitle}>Death Trigger</Text>
    <View style={styles.infoCard}><Text style={styles.body}>Simulated death trigger with delayed confirmation. Not real identity verification and not a legal instrument. The button below only changes this screen’s local demo state; it does not submit a report.</Text><Pressable disabled={serverFrozen} style={[styles.triggerButton, (frozenDemo || serverFrozen) && styles.triggerReset, serverFrozen && styles.disabled]} onPress={() => { setFrozenDemo((value) => !value); setMessage(frozenDemo ? "Local demo reset." : "Local demo only. No backend action was sent."); }}><Text style={styles.triggerText}>{serverFrozen ? "Death Trigger Confirmed" : frozenDemo ? "Reset Local Demo" : "Local Demo Trigger"}</Text></Pressable></View>
    <Pressable style={styles.policyHeading} onPress={() => setExpanded((value) => !value)}><Text style={styles.policyTitle}>{expanded ? "▾" : "▸"} Advanced Policy Text And Prolog Facts</Text><Text style={styles.policyHint}>{policyId ? `Policy ${policyId} · default writing mode ${defaultWritingMode}` : `Default writing mode ${defaultWritingMode}`}</Text></Pressable>
    {expanded ? <View style={styles.policyPanel}>{serverFrozen || frozenDemo ? <Text accessibilityRole="alert" style={styles.message}>Policy is frozen and read-only.</Text> : null}<Text style={styles.body}>Policy ID: {policyId ?? "Not saved"}</Text><Text style={styles.body}>Compiled default writing mode: {defaultWritingMode}</Text><TextInput editable={!serverFrozen && !frozenDemo} value={policy} onChangeText={(value) => { setPolicy(value); setPolicySyntax(undefined); }} multiline style={[styles.policyInput, policySyntax && styles.policyInputError]} placeholder={'protocol trusted_person:\n  may see existence of entries mentioning trusted_person\n  default writing mode lightfix'} placeholderTextColor="#795638" />{policySyntax ? <View accessibilityRole="alert" style={styles.syntaxError}><Text style={styles.syntaxTitle}>PolicySyntaxError · line {policySyntax.line}, column {policySyntax.column}</Text><Text style={styles.syntaxLine}>{policy.split(/\r?\n/)[policySyntax.line - 1] ?? ""}</Text><Text style={styles.syntaxCaret}>{" ".repeat(Math.max(0, policySyntax.column - 1))}^</Text></View> : null}<Pressable disabled={policyBusy || frozenDemo || serverFrozen} style={[styles.compileButton, (frozenDemo || serverFrozen) && styles.disabled]} onPress={compilePolicy}><Text style={styles.primaryText}>{policyBusy ? "Checking..." : "Check and Save"}</Text></Pressable><Text style={styles.sectionTitle}>Compiled Facts</Text><Text style={styles.facts}>{facts || "No compiled facts yet."}</Text>{policyId && !serverFrozen ? confirmFreeze ? <View style={styles.infoCard}><Text style={styles.body}>Freeze this policy permanently? Future policy edits will be disabled.</Text><View style={styles.actionRow}><Pressable disabled={policyBusy} onPress={() => void freezePolicy()} style={styles.smallAction}><Text style={styles.actionText}>{policyBusy ? "Freezing..." : "Confirm freeze"}</Text></Pressable><Pressable disabled={policyBusy} onPress={() => setConfirmFreeze(false)} style={styles.smallAction}><Text style={styles.actionText}>Cancel</Text></Pressable></View></View> : <Pressable disabled={policyBusy} style={styles.compileButton} onPress={() => setConfirmFreeze(true)}><Text style={styles.primaryText}>Freeze policy</Text></Pressable> : null}</View> : null}
    <Text style={styles.sectionTitle}>Letters and Final Wishes</Text>
    {[...letters, ...finalWishes].map((item) => <View key={item.itemId} style={styles.letterCard}><View style={styles.personHeading}><View style={{ flex: 1 }}><Text style={styles.letterTitle}>✉ {item.title}</Text><Text style={styles.body}>{item.itemType === "FINALWISHES" ? "Released only after the death trigger is confirmed" : item.releaseDate ? "Opens on " + item.releaseDate : "No scheduled date"}</Text></View><Text style={styles.badge}>{item.itemType === "FINALWISHES" ? "FINAL WISHES" : item.isDraft === false ? "LETTER" : "DRAFT"}</Text></View><Text numberOfLines={2} style={styles.body}>{item.content}</Text>{item.isDraft !== false ? <Pressable onPress={() => { setPublishItem(item); setAck(false); }} style={styles.publishButton}><Text style={styles.primaryText}>Publish {item.itemType === "FINALWISHES" ? "Final Wishes" : "letter"}</Text></Pressable> : null}</View>)}
    <Pressable disabled={serverFrozen} style={[styles.writeButton, serverFrozen && styles.disabled]} onPress={() => { setShowWish(true); setWishType("LETTEROFWISHES"); setMessage(""); }}><Text style={styles.primaryText}>+ Write a letter or Final Wishes</Text></Pressable>
    <View style={styles.disclaimer}><MaterialCommunityIcons name="scale-balance" size={14} color="#A52D22"/><Text style={styles.disclaimerText}>Not a legal will. Philippine law has formal requirements for wills.</Text></View>
    {message ? <Text accessibilityRole="alert" style={styles.message}>{message}</Text> : null}

    <Modal transparent visible={showRegister} animationType="slide" onRequestClose={() => setShowRegister(false)}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, compact && styles.sheetCompact]}>
          <ScrollView contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.sectionTitle}>Second User</Text>
            <Text style={styles.sheetTitle}>Register a trusted person</Text>
            <TextInput value={inviteName} onChangeText={setInviteName} placeholder="Full name" placeholderTextColor="#795638" style={styles.input} />
            <TextInput value={inviteHandle} onChangeText={setInviteHandle} placeholder="Lowercase handle (e.g. maria)" autoCapitalize="none" autoCorrect={false} placeholderTextColor="#795638" style={styles.input} />
            <Text style={styles.body}>Use a handle like maria, not an email address. Use the same handle in their policy. Example name: Maria Dela Cruz.</Text>
            <Pressable onPress={() => setInviteCanReportDeath((value) => !value)} style={styles.ackRow} accessibilityRole="checkbox" accessibilityState={{ checked: inviteCanReportDeath }}>
              <MaterialCommunityIcons name={inviteCanReportDeath ? "checkbox-marked" : "checkbox-blank-outline"} size={21} color={ink} />
              <Text style={styles.body}>Designate as death reporter (does not grant diary access)</Text>
            </Pressable>
            <Text style={styles.body}>Choose at least one trusted person to report the simulated death trigger. Only the designated reporter can submit it.</Text>
            <Text style={styles.sectionTitle}>Relationship</Text>
            <View style={[styles.pill, styles.pillSelected]}><Text style={styles.pillText}>Trusted person</Text></View>
            <View style={styles.infoCard}><Text style={styles.badge}>SUGGESTED ACCESS</Text><Text style={styles.body}>Start with the least access. They can learn that entries mentioning them exist, read summaries of family entries, and receive your letter on its date. Business notes stay hidden. Add more only if you need to.</Text></View>
            <Text style={styles.sectionTitle}>What they may see</Text>
            <View style={styles.infoCard}><Text style={styles.body}>Access can be edited after the trusted person joins, because the backend only accepts policy rules for an existing person.</Text>{entries.slice(0, 6).map((entry) => <Text key={entry.id} style={styles.body}>• {entry.date} ({entry.category}) - suggested summary</Text>)}</View>
            <View style={styles.actionRow}>
              <Pressable disabled={busy} onPress={registerPerson} style={styles.saveButton}><Text style={styles.primaryText}>{busy ? "Creating…" : "Register"}</Text></Pressable>
              <Pressable onPress={() => setShowRegister(false)} style={styles.cancelButton}><Text style={styles.actionText}>Cancel</Text></Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>

    <Modal transparent visible={showWish} animationType="slide" onRequestClose={() => setShowWish(false)}><View style={styles.backdrop}><View style={[styles.sheet, compact && styles.sheetCompact]}><ScrollView contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled"><Text style={styles.sectionTitle}>{wishType === "FINALWISHES" ? "Final Wishes" : "Letter of Wishes"}</Text><Text style={styles.sheetTitle}>Write a message or wish</Text><View style={styles.pills}><Pressable accessibilityRole="button" accessibilityState={{ selected: wishType === "LETTEROFWISHES" }} onPress={() => setWishType("LETTEROFWISHES")} style={[styles.pill, wishType === "LETTEROFWISHES" && styles.pillSelected]}><Text style={styles.pillText}>Letter (open on a date)</Text></Pressable><Pressable accessibilityRole="button" accessibilityState={{ selected: wishType === "FINALWISHES" }} onPress={() => { setWishType("FINALWISHES"); setReleaseDate(""); setShowCalendar(false); }} style={[styles.pill, wishType === "FINALWISHES" && styles.pillSelected]}><Text style={styles.pillText}>Final Wishes (after death)</Text></Pressable></View>{wishType === "FINALWISHES" ? <Text style={styles.body}>Final Wishes are prepared now and remain sealed until the death trigger is confirmed, the recipient’s grant is released, and the saved policy allows access.</Text> : null}<TextInput value={title} onChangeText={setTitle} placeholder="Title, e.g. To my friend" placeholderTextColor="#795638" style={styles.input}/><Text style={styles.sectionTitle}>Who may read it</Text><View style={styles.pills}>{people.length ? people.map((person) => <Pressable key={person.uid} accessibilityRole="button" accessibilityState={{ selected: recipientId === person.uid }} onPress={() => setRecipientId(person.uid)} style={[styles.pill, recipientId === person.uid && styles.pillSelected]}><Text style={styles.pillText}>{person.name}</Text></Pressable>) : <Text style={styles.body}>Register a trusted person first.</Text>}</View><Text style={styles.body}>{selectedRecipient ? `Selected: ${selectedRecipient.name}` : "Tap a trusted person's name to select who may read this message."}</Text><Text style={styles.sectionTitle}>Your message</Text><TextInput multiline value={wish} onChangeText={setWish} placeholder="Dear..." placeholderTextColor="#795638" style={styles.messageInput}/>{wishType === "LETTEROFWISHES" ? <><Text style={styles.sectionTitle}>Opens on</Text><Pressable accessibilityRole="button" accessibilityLabel="Choose release date" onPress={() => { const month = releaseDate.slice(0, 7); if (month) setCalendarMonth(month); setShowCalendar((open) => !open); }} style={styles.dateButton}><Text style={[styles.dateButtonText, !releaseDate && styles.datePlaceholder]}>{releaseDate || "Choose a date"}</Text><MaterialCommunityIcons name="calendar-month-outline" size={20} color={ink}/></Pressable>{showCalendar ? <View style={styles.calendar}><View style={styles.calendarHeader}><Pressable accessibilityLabel="Previous month" onPress={() => changeCalendarMonth(-1)} style={styles.monthArrow}><MaterialCommunityIcons name="chevron-left" size={22} color={ink}/></Pressable><Text style={styles.calendarMonth}>{new Date(calendarYear, calendarMonthNumber - 1, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" })}</Text><Pressable accessibilityLabel="Next month" onPress={() => changeCalendarMonth(1)} style={styles.monthArrow}><MaterialCommunityIcons name="chevron-right" size={22} color={ink}/></Pressable></View><View style={styles.calendarGrid}>{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <Text key={day} style={[styles.weekday, styles.calendarCell]}>{day}</Text>)}</View><View style={styles.calendarGrid}>{calendarCells.map((day, index) => day === null ? <View key={`blank-${index}`} style={styles.calendarCell}/> : <Pressable key={day} accessibilityRole="button" accessibilityLabel={`${calendarMonth}-${String(day).padStart(2, "0")}`} onPress={() => chooseReleaseDate(day)} style={[styles.calendarCell, styles.calendarDay, releaseDate === `${calendarMonth}-${String(day).padStart(2, "0")}` && styles.calendarDaySelected]}><Text style={styles.calendarDayText}>{day}</Text></Pressable>)}</View></View> : null}</> : null}<View style={styles.disclaimer}><MaterialCommunityIcons name="scale-balance" size={14} color="#A52D22"/><Text style={styles.disclaimerText}>Not a legal will. Philippine law has formal requirements for wills.</Text></View><View style={styles.actionRow}><Pressable disabled={busy} onPress={saveWish} style={styles.saveButton}><Text style={styles.primaryText}>{busy ? "Saving..." : wishType === "FINALWISHES" ? "Save Final Wishes" : "Save Letter"}</Text></Pressable><Pressable onPress={() => setShowWish(false)} style={styles.cancelButton}><Text style={styles.actionText}>Cancel</Text></Pressable></View></ScrollView></View></View></Modal>

    <Modal transparent visible={Boolean(publishItem)} animationType="slide" onRequestClose={() => setPublishItem(undefined)}><View style={styles.backdrop}><View style={styles.sheet}><ScrollView contentContainerStyle={styles.sheetContent}><Text style={styles.sectionTitle}>Letter of Wishes</Text><Text style={styles.sheetTitle}>Before you publish</Text><Text style={styles.body}>{publishItem?.disclaimer}</Text><Pressable style={styles.ackRow} onPress={() => setAck((value) => !value)}><MaterialCommunityIcons name={ack ? "checkbox-marked" : "checkbox-blank-outline"} size={21} color={ink}/><Text style={styles.body}>I understand this disclaimer.</Text></Pressable><View style={styles.actionRow}><Pressable disabled={!ack || busy} onPress={publishWish} style={[styles.saveButton, (!ack || busy) && styles.dimmed]}><Text style={styles.primaryText}>{busy ? "Publishing..." : "Publish"}</Text></Pressable><Pressable onPress={() => setPublishItem(undefined)} style={styles.cancelButton}><Text style={styles.actionText}>Cancel</Text></Pressable></View></ScrollView></View></View></Modal>

    <Modal transparent visible={Boolean(removePerson)} animationType="fade" onRequestClose={() => setRemovePerson(undefined)}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.sectionTitle}>Remove access</Text>
          <Text style={styles.body}>Remove {removePerson?.name}’s entry access rules? Their account remains registered, but the policy will no longer grant them access to tagged entries.</Text>
          <View style={styles.actionRow}>
            <Pressable disabled={policyBusy} onPress={confirmRemoveAccess} style={[styles.saveButton, policyBusy && styles.dimmed]}><Text style={styles.primaryText}>{policyBusy ? "Removing..." : "Remove access"}</Text></Pressable>
            <Pressable disabled={policyBusy} onPress={() => setRemovePerson(undefined)} style={styles.cancelButton}><Text style={styles.actionText}>Cancel</Text></Pressable>
          </View>
        </View>
      </View>
    </Modal>

    <Modal transparent visible={Boolean(unregisterPerson)} animationType="fade" onRequestClose={() => setUnregisterPerson(undefined)}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.sectionTitle}>Unregister trusted person</Text>
          <Text style={styles.body}>
            Unregister {unregisterPerson?.name} from this owner? Their access rules, active grants, and outstanding invitations will be revoked. Their account will not be deleted, and you can invite them again later.
          </Text>
          <View style={styles.actionRow}>
            <Pressable disabled={policyBusy} onPress={confirmUnregisterPerson} style={[styles.saveButton, policyBusy && styles.dimmed]}><Text style={styles.primaryText}>{policyBusy ? "Unregistering..." : "Unregister"}</Text></Pressable>
            <Pressable disabled={policyBusy} onPress={() => setUnregisterPerson(undefined)} style={styles.cancelButton}><Text style={styles.actionText}>Cancel</Text></Pressable>
          </View>
        </View>
      </View>
    </Modal>

    <Modal transparent visible={Boolean(accessPerson)} animationType="slide" onRequestClose={() => setAccessPerson(undefined)}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, compact && styles.sheetCompact]}>
          <ScrollView contentContainerStyle={styles.sheetContent}>
            <Text style={styles.sectionTitle}>Edit Access</Text>
            <Text style={styles.sheetTitle}>Edit {accessPerson?.name}</Text>
            <Text style={styles.body}>Choose an access level for each tagged topic. Your saved choices are selected when this opens.</Text>
            {entries.map((entry) => {
              const entryTags = (entry.tags ?? []).filter((tag) => tags.includes(tag));
              return <View key={entry.id} style={styles.accessEntry}>
                <Text style={styles.body}>{entry.date} ({entry.category})</Text>
                <Text numberOfLines={2} style={styles.entryExcerpt}>{entry.excerpt}</Text>
                {entryTags.map((tag) => <View key={tag} style={styles.accessEntry}>
                  <Text style={styles.body}>Tag: {tag}</Text>
                  <View style={styles.accessRow}>
                    {(["EXISTENCE", "SUMMARY", "READ", "HIDE"] as AccessLevel[]).map((level) => {
                      const selected = (levels[tag] ?? "SUMMARY") === level;
                      return <Pressable key={level} onPress={() => setLevels((current) => ({ ...current, [tag]: level }))} style={[styles.accessPill, selected && styles.accessPillSelected]}>
                        <Text style={styles.accessText}>{level}</Text>
                      </Pressable>;
                    })}
                  </View>
                </View>)}
              </View>;
            })}
            {!tags.length ? <Text style={styles.message}>No entries have policy-compatible tags. Saving will create a rule that allows only entry existence when they are mentioned.</Text> : null}
            <View style={styles.actionRow}>
              <Pressable disabled={policyBusy} onPress={saveAccess} style={[styles.saveButton, policyBusy && styles.dimmed]}><Text style={styles.primaryText}>{policyBusy ? "Saving..." : "Save access"}</Text></Pressable>
              <Pressable disabled={policyBusy} onPress={() => setAccessPerson(undefined)} style={styles.cancelButton}><Text style={styles.actionText}>Cancel</Text></Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  </ScrollView>;
}

function toPolicyIdentifier(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/^[^a-z]+/, "trusted_person").slice(0, 31) || "trusted_person";
}

function getPolicyRulesForPerson(policyText: string, person: Person) {
  const name = toPolicyIdentifier(person.handle);
  const pattern = "(?:^|\\n)\\s*protocol\\s+" + name + "\\s*:\\s*([\\s\\S]*?)(?=\\n\\s*protocol\\s+[a-z][a-z0-9_]{0,30}\\s*:|$)";
  const protocol = new RegExp(pattern, "i").exec(policyText);
  return protocol?.[1].split(/\r?\n/).map((line) => line.trim()).filter(Boolean) ?? [];
}

function getCompiledDefaultWritingMode(facts: unknown): string {
  if (!Array.isArray(facts)) return "verbatim";
  const fact = facts.find((value): value is string =>
    typeof value === "string" && /^default_writing_mode\((verbatim|lightfix|review)\)\.$/.test(value),
  );
  return fact?.match(/^default_writing_mode\((verbatim|lightfix|review)\)\.$/)?.[1] ?? "verbatim";
}

function getLegacyErrorMessage(error: unknown, action: string): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Your session expired. Sign in again and retry.";
    if (error.status === 403) return "Your owner account is not allowed to perform this action.";
    if (error.status === 404) return "The requested Legacy data could not be found.";
    if (error.status === 409) return "This Legacy change conflicts with the current account or policy state.";
    if (error.status === 400) {
      if (action.includes("policy")) return "The policy was not saved. Check its syntax and make sure each protocol uses a registered person's exact lowercase handle.";
      if (action.includes("invite")) return "The invitation was not created. Check that the name and lowercase handle are valid.";
      return "Some Legacy data was invalid. Check the form and try again.";
    }
    if (error.status >= 500) return "The Legacy service is temporarily unavailable. Try again shortly.";
    return error.message;
  }
  if (error instanceof Error) {
    if (error.message.includes("EXPO_PUBLIC_API_BASE_URL")) return "Backend URL has not been configured. Set EXPO_PUBLIC_API_BASE_URL before using Legacy Mode.";
    return error.message;
  }
  return `Could not ${action}. Please try again.`;
}

const styles = StyleSheet.create({
  content: { width: "100%", maxWidth: 1120, alignSelf: "center", paddingHorizontal: 12, paddingTop: 10, paddingBottom: 100, gap: 7 },
  contentCompact: { maxWidth: 480, paddingHorizontal: 9, paddingTop: 6, gap: 5 },
  title: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 30, lineHeight: 38 },
  titleCompact: { fontSize: 27, lineHeight: 32 },
  sectionTitle: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 15, lineHeight: 19 },
  body: { color: ink, fontFamily: "Georgia", fontSize: 11, lineHeight: 14 },
  emptySecondUser: { minHeight: 85, justifyContent: "center", paddingHorizontal: 14, borderWidth: 1, borderColor: border, borderRadius: 10, backgroundColor: card },
  emptyCopy: { color: "#F6DFC5", fontFamily: "EternitaScript", fontSize: 13, fontStyle: "italic" },
  personCard: { padding: 9, gap: 5, borderWidth: 1, borderColor: border, borderRadius: 10, backgroundColor: card },
  registeredPersonCard: { borderWidth: 1.5, backgroundColor: "#E4A35C" },
  inviteNotice: { paddingHorizontal: 10, paddingVertical: 7, borderWidth: 1, borderColor: border, borderRadius: 8, backgroundColor: "#F3B872" },
  inviteCode: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 11 },
  personDetails: { gap: 2, paddingLeft: 2 },
  personRule: { color: "#9C3020", fontFamily: "Georgia", fontSize: 9, lineHeight: 12 },
  personHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 },
  personName: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 13 },
  badge: { color: ink, fontFamily: "Georgia", fontWeight: "700", fontSize: 8, borderWidth: 1, borderColor: border, borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
  actionRow: { flexDirection: "row", gap: 6 },
  smallAction: { flex: 1, minHeight: 28, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: border, borderRadius: 14, backgroundColor: orange },
  editAccessAction: { minHeight: 40 },
  removeAction: { backgroundColor: "#E9A15F" },
  unregisterAction: { backgroundColor: "#D88962" },
  actionText: { color: ink, fontFamily: "Georgia", fontSize: 9 },
  registerButton: { minHeight: 34, justifyContent: "center", alignItems: "center", borderRadius: 18, backgroundColor: "#A75905", borderColor: "#B16B20", borderWidth: 2 },
  primaryText: { color: "#FFF6EA", fontFamily: "EternitaDisplayBold", fontSize: 12 },
  infoCard: { padding: 9, gap: 7, backgroundColor: card, borderWidth: 1, borderColor: border, borderRadius: 9 },
  triggerButton: { height: 28, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: "#9D3225", borderRadius: 14, backgroundColor: "#EF5149" },
  triggerReset: { backgroundColor: orange, borderColor: border },
  triggerText: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 11 },
  policyHeading: { padding: 9, borderWidth: 1, borderColor: border, borderRadius: 7, backgroundColor: "#AE6D2B", gap: 4 },
  policyTitle: { color: "#FFF6EA", fontFamily: "EternitaDisplayBold", fontSize: 12 },
  policyHint: { color: "#F5D7B7", fontFamily: "Georgia", fontSize: 9 },
  policyPanel: { marginTop: -7, padding: 9, gap: 6, borderWidth: 1, borderColor: border, backgroundColor: "#AE6D2B" },
  policyInput: { minHeight: 115, padding: 9, borderWidth: 1, borderColor: "#805326", borderRadius: 5, backgroundColor: "#D8A774", color: ink, fontFamily: "Georgia", fontSize: 10, textAlignVertical: "top" },
  policyInputError: { borderColor: "#A52E22", borderWidth: 2 },
  syntaxError: { padding: 8, borderWidth: 1, borderColor: "#A52E22", borderRadius: 6, backgroundColor: "#F6B78A", gap: 3 },
  syntaxTitle: { color: "#7C281E", fontFamily: "Georgia", fontWeight: "700", fontSize: 10 },
  syntaxLine: { color: ink, fontFamily: "monospace", fontSize: 10 },
  syntaxCaret: { color: "#A52E22", fontFamily: "monospace", fontSize: 10, marginTop: -2 },
  disabled: { opacity: 0.65 },
  compileButton: { height: 32, justifyContent: "center", alignItems: "center", borderRadius: 16, backgroundColor: "#895017" },
  facts: { color: ink, fontFamily: "Georgia", fontSize: 9, lineHeight: 12 },
  letterCard: { padding: 8, gap: 4, borderWidth: 1, borderColor: border, borderRadius: 9, backgroundColor: card },
  letterTitle: { color: ink, fontFamily: "Georgia", fontSize: 11, fontWeight: "700" },
  publishButton: { alignSelf: "flex-start", paddingHorizontal: 9, paddingVertical: 4, borderRadius: 12, backgroundColor: "#A75905" },
  writeButton: { minHeight: 32, justifyContent: "center", paddingHorizontal: 11, borderWidth: 1, borderColor: border, borderRadius: 8, backgroundColor: "#B67531" },
  disclaimer: { minHeight: 29, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 8, borderWidth: 1, borderColor: "#AB3025", borderRadius: 8, backgroundColor: "#E79E58" },
  disclaimerText: { flex: 1, color: "#FFF0DF", fontFamily: "EternitaScript", fontSize: 12 },
  message: { color: "#7C281E", fontFamily: "Georgia", fontSize: 10, lineHeight: 14 },
  backdrop: { flex: 1, justifyContent: "flex-end", alignItems: "center", backgroundColor: "rgba(20,10,3,0.62)" },
  sheet: { width: "100%", maxWidth: 680, maxHeight: "91%", borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, borderColor: border, backgroundColor: orange, overflow: "hidden" },
  sheetCompact: { maxWidth: 480 },
  sheetContent: { padding: 12, paddingBottom: 25, gap: 8 },
  sheetTitle: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 22, lineHeight: 27 },
  pills: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 7 },
  pill: { paddingHorizontal: 11, paddingVertical: 6, borderWidth: 1, borderColor: border, borderRadius: 16, backgroundColor: "#EAA259" },
  pillSelected: { backgroundColor: "#995D1F" },
  pillText: { color: ink, fontFamily: "Georgia", fontSize: 10 },
  input: { minHeight: 37, paddingHorizontal: 10, borderWidth: 1, borderColor: border, borderRadius: 9, backgroundColor: "#C99866", color: ink, fontFamily: "Georgia", fontSize: 11 },
  dateButton: { minHeight: 38, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderWidth: 1, borderColor: border, borderRadius: 9, backgroundColor: "#C99866" },
  dateButtonText: { color: ink, fontFamily: "Georgia", fontSize: 11 },
  datePlaceholder: { color: "#795638" },
  calendar: { padding: 8, gap: 5, borderWidth: 1, borderColor: border, borderRadius: 9, backgroundColor: "#E9A259" },
  calendarHeader: { minHeight: 32, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  monthArrow: { width: 32, height: 30, alignItems: "center", justifyContent: "center", borderRadius: 15, backgroundColor: "#D38A3D" },
  calendarMonth: { color: ink, fontFamily: "EternitaDisplayBold", fontSize: 14 },
  calendarGrid: { flexDirection: "row", flexWrap: "wrap" },
  calendarCell: { width: "14.2857%", minHeight: 30, alignItems: "center", justifyContent: "center" },
  weekday: { color: ink, fontFamily: "Georgia", fontWeight: "700", fontSize: 9 },
  calendarDay: { borderRadius: 16 },
  calendarDaySelected: { backgroundColor: "#995D1F" },
  calendarDayText: { color: ink, fontFamily: "Georgia", fontSize: 11 },
  messageInput: { minHeight: 105, padding: 10, borderWidth: 1, borderColor: border, borderRadius: 9, backgroundColor: "#C99866", color: ink, fontFamily: "Georgia", fontSize: 11, textAlignVertical: "top" },
  saveButton: { flex: 1, minHeight: 36, justifyContent: "center", alignItems: "center", borderRadius: 18, backgroundColor: "#895017" },
  cancelButton: { minWidth: 100, minHeight: 36, justifyContent: "center", alignItems: "center", borderWidth: 1, borderColor: border, borderRadius: 18, backgroundColor: "#E6A05B" },
  dimmed: { opacity: 0.5 },
  ackRow: { minHeight: 32, flexDirection: "row", alignItems: "center", gap: 7 },
  accessEntry: { padding: 7, gap: 4, borderTopWidth: 1, borderColor: "#A96831" },
  entryExcerpt: { color: "#654629", fontFamily: "Georgia", fontSize: 9 },
  accessRow: { flexDirection: "row", gap: 4 },
  accessPill: { flex: 1, minHeight: 23, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: "#D39A60" },
  accessPillSelected: { backgroundColor: "#995D1F" },
  accessText: { color: ink, fontFamily: "Georgia", fontSize: 7, fontWeight: "700" },
});

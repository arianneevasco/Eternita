# Extra Feature Approval Process

## Overview

This document records the process for requesting and approving extra features beyond the original scope for the Eternita project.

---

## Extra Features Requested

| Feature | Paradigm | Why It Fits |
|---------|----------|-------------|
| **Constellation** | Visual/memory mapping | Creates a visual constellation of memories/entries over time, aligning with the diary's timeline and reflection purpose |
| **Mood Insight** | Analytics/pattern recognition | Analyzes mood patterns across entries to provide insights, consistent with the personal reflection and self-understanding goals |
| **Speech to Text** | Accessibility/input method | Allows voice entry creation, improving accessibility and ease of daily journaling |
| **Letter to Wish** | Time-gated content | Enables writing future letters with release dates, directly supporting the existing release-date and time-gated letter architecture |
| **Bucket List** | Goal tracking | Tracks life goals and aspirations, complementing the diary's purpose of capturing life journey |

---

## Access Protocol Compliance

All proposed extra features must comply with Eternita's **Vault Access Rule**:

- **No direct vault access**: Features cannot bypass the backend access control layer
- **Deny-by-default / deny-beats-allow**: All data retrieval goes through Prolog policy evaluation
- **Release date enforcement**: Time-gated content (Letter to Wish, Bucket List milestones) respects existing release-date logic
- **Frozen policy after death trigger**: Features honor the immutable policy state post-trigger
- **Neutral refusal**: When access is denied, features return neutral responses without confirming/denying existence
- **Entry citation**: Any AI-generated insights (Mood Insight, Constellation) cite actual entry dates and quote permitted entries only

Each feature integrates through the existing **tool layer** (Firestore search, Policy checker, Date checker, Citation formatter, Safe-refusal handler) rather than direct vault access.

---

## Instructor Consultation & Approval

**Instructor Reply** (recorded in Kaneo):

> "we consulted our prof through personal and discord online consultation. The professor suggested **Constellation**, **Speech to Text**, and **Face Recognition** as the extra features to pursue."

**Status**: ✅ Approved for scope review (Constellation, Speech to Text, Face Recognition)

**Date**: 2026-11-04 | 2026-12-07

**Consultation Method**: Personal meeting + Discord online consultation

**Professor's Recommended Features**:
1. **Constellation** — Visual memory mapping
2. **Speech to Text** — Voice entry input
3. **Face Recognition** — Photo-based memory association

**Note**: Mood Insight, Letter to Wish, and Bucket List were not recommended by the professor and require separate approval if the team wishes to pursue them.

---

## Next Steps

1. Each feature requires individual scope definition and effort estimation
2. Implementation must follow the existing backend tool architecture
3. Access control integration must be verified for each feature
4. Testing must include access protocol edge cases

---

## Notes

- This document serves as the formal record in Kaneo per acceptance criteria #3
- No development work begins on any extra feature until individual scope is approved
- Features are evaluated independently; approval of one does not imply approval of others
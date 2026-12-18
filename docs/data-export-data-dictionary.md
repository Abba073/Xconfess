# Data Export Data Dictionary

This dictionary describes the version 1.0 `export_manifest.json` shipped beside
`complete_data.json` and `confessions.csv`. The manifest is the machine-readable
source of field names, types, nullability, and short descriptions. This page
adds synthetic examples and explains why each field is included. Empty
collections remain arrays; redacted records retain only the identifiers,
timestamps, and limited metadata listed here.

## Files

| File | Source | Purpose |
|---|---|---|
| `complete_data.json` | User-owned application records | Snapshot of the account’s exportable records and redaction summary. |
| `confessions.csv` | User-owned confession records | Spreadsheet-friendly view of confession fields. Rows may have different redaction fields; absent cells are blank. |
| `export_manifest.json` | Generated schema metadata | Describes the other two files; intentionally does not list itself. |

`export_manifest.json` describes these files. It does not contain a copy of
the user’s records.

### Manifest fields

The outer object has `schemaVersion` (string, for example `"1.0"`) and `files`
(array). Each `files[]` item has `name` (string), `source` (string), and
`fields` (array). Each `fields[]` item has `name` (string), `type` (string),
`nullable` (boolean), and `description` (string). For example:

```json
{
  "schemaVersion": "1.0",
  "files": [
    {
      "name": "complete_data.json",
      "source": "user-owned application records",
      "fields": [
        {
          "name": "userId",
          "type": "string",
          "nullable": false,
          "description": "Synthetic account identifier"
        }
      ]
    }
  ]
}
```

The example is synthetic; the generated manifest includes the full field list.

## `complete_data.json`

### Top-level fields

| Field | Type / nullable | Synthetic example | Privacy rationale |
|---|---|---|---|
| `userId` | string / no | `"user-123"` | Identifies the account the snapshot belongs to. |
| `exportedAt` | string / no | `"2026-01-02T03:04:05.000Z"` | Records when this point-in-time snapshot was compiled. |
| `userStatus` | string / no | `"active"` | Reports only whether the account was active or deactivated. |
| `exportManifest` | object / no | `{"schemaVersion":"1.0","files":[]}` | Carries the versioned schema description with the archive. |
| `confessions` | array / no | `[{"id":"c-123","message":"Synthetic text","_redacted":false}]` | Contains the owner’s confession records; content is masked when required by deletion, moderation, or account status. |
| `comments` | array / no | `[{"id":12,"content":"Synthetic comment","_redacted":false}]` | Contains the owner’s comments with deleted/deactivated text masked. |
| `messages` | array / no | `[{"id":15,"content":"Synthetic message","replyContent":null,"_redacted":false}]` | Contains the owner’s messages; counterpart identity is not included. |
| `tips` | array / no | `[{"id":"t-123","amount":2.5,"senderAddress":"[REDACTED]"}]` | Keeps the account’s tip amount and status while hiding counterpart wallet addresses. |
| `reports` | array / no | `[{"id":"r-123","type":"spam","resolver":"[REDACTED]"}]` | Keeps the account’s report history while omitting staff identities. |
| `moderationLogs` | array / no | `[{"id":"m-123","moderationStatus":"flagged","reviewedBy":"[REDACTED]"}]` | Provides the account’s moderation record without reviewer identity or raw model prompts. |
| `reactions` | array / no | `[]` | Reserved collection; currently always empty. |
| `_redactionPolicy` | object / no | `{"deletedContentMasked":true,"moderatedContentMasked":true,"deactivatedUserContentMasked":false}` | Makes privacy transformations explicit without exposing internal detection signals. |
| `_redactionPolicy.description` | string / no | `"Content redacted according to deletion and moderation policies"` | Explains masking in plain language. |
| `_redactionPolicy.deletedContentMasked` | boolean / no | `true` | States that deleted content is masked. |
| `_redactionPolicy.moderatedContentMasked` | boolean / no | `true` | States that moderation-removed content is masked. |
| `_redactionPolicy.deactivatedUserContentMasked` | boolean / no | `false` | States whether deactivated-account content was masked in this export. |

### Record fields

The following paths are inside the corresponding collection (`[]` means one
record). A field described as conditional is omitted when it does not apply to
that record.

| Field path | Type / nullable | Example | Privacy rationale |
|---|---|---|---|
| `confessions[].id` | string / no | `"c-123"` | Retained to distinguish the owner’s records. |
| `confessions[].message` | string / no | `"Synthetic text"` or `"[REDACTED: Content was deleted]"` | Supplies permitted content or a fixed masking notice. |
| `confessions[].gender` | string / yes | `"prefer_not_to_say"` | Optional author-selected value; absent on redacted records. |
| `confessions[].created_at` | string / no | `"2026-01-01T00:00:00.000Z"` | Preserves the owner’s timeline. |
| `confessions[].view_count` | number / conditional | `4` | Included only for visible content. |
| `confessions[].isAnchored` | boolean / conditional | `false` | Reports public anchor state without revealing confession text. |
| `confessions[].stellarTxHash` | string / conditional | `"synthetic-tx-hash"` | Public transaction reference, included only for visible content. |
| `confessions[]._redacted` | boolean / no | `true` | States whether content was masked. |
| `confessions[]._reason` | string / conditional | `"deleted"` | Gives only a coarse reason, not an internal risk score. |
| `confessions[].deletedAt` | string / conditional | `"2026-01-02T00:00:00.000Z"` | Appears only on deleted records. |
| `confessions[].moderationStatus` | string / conditional | `"rejected"` | Appears only when moderation caused masking. |
| `confessions[].metadata` | object / conditional | `{"originalLength":18}` | Limited non-content context for a redacted record. Its possible keys are `wasAnchored`, `hadReactions`, `moderationScore`, `moderationFlags`, and `originalLength`; each is conditional and may be absent. |
| `comments[].id` | number / no | `12` | Identifies the owner’s comment. |
| `comments[].content` | string / no | `"Synthetic comment"` or `"[REDACTED: Comment was deleted]"` | Supplies permitted text or a fixed masking notice. |
| `comments[].createdAt` | string / conditional | `"2026-01-01T00:00:00.000Z"` | Preserves the comment timeline. |
| `comments[].confessionId` | string / conditional | `"c-123"` | Connects the comment to a record without exposing its author. |
| `comments[].parentId` | number / conditional | `8` | Preserves reply structure when present. |
| `comments[]._redacted` | boolean / conditional | `true` | States whether comment text was masked. |
| `comments[]._reason` | string / conditional | `"deleted"` | Gives a coarse masking reason. |
| `messages[].id` | number / no | `15` | Identifies the owner’s message. |
| `messages[].content` | string / no | `"Synthetic message"` or `"[REDACTED: User account deactivated]"` | Supplies permitted text or a fixed masking notice. |
| `messages[].replyContent` | string / yes | `null` | Contains the reply if present; deactivated content is masked. |
| `messages[].createdAt` | string / conditional | `"2026-01-01T00:00:00.000Z"` | Preserves message timing. |
| `messages[].repliedAt` | string / yes | `null` | Indicates when a reply was recorded. |
| `messages[].confessionId` | string / conditional | `"c-123"` | Connects the message to a record. |
| `messages[]._redacted` | boolean / no | `false` | States whether message content was masked. |
| `messages[]._reason` | string / conditional | `"user_deactivated"` | Gives a coarse masking reason. |
| `tips[].id` | string / no | `"t-123"` | Identifies the owner’s tip record. |
| `tips[].amount` | number / no | `2.5` | Preserves the recorded amount. |
| `tips[].verificationStatus` | string / no | `"verified"` | Reports the tip’s verification outcome. |
| `tips[].confessionId` | string / no | `"c-123"` | Connects the tip to the owner’s record. |
| `tips[].createdAt` | string / no | `"2026-01-01T00:00:00.000Z"` | Preserves the tip timeline. |
| `tips[].senderAddress` | string / no | `"[REDACTED]"` | Always hides a counterpart wallet address. |
| `tips[]._redacted` | boolean / no | `true` | Marks counterpart information as masked. |
| `tips[]._reason` | string / no | `"counterpart_privacy"` | Explains masking without disclosing identity. |
| `reports[].id` | string / no | `"r-123"` | Identifies the owner’s report. |
| `reports[].confessionId` | string / no | `"c-123"` | Connects the report to a record. |
| `reports[].type` | string / no | `"spam"` | Reports the selected category. |
| `reports[].reason` | string / yes | `"Synthetic report reason"` | Preserves the owner’s submitted explanation. |
| `reports[].status` | string / no | `"resolved"` | Reports the workflow state. |
| `reports[].createdAt` | string / no | `"2026-01-01T00:00:00.000Z"` | Preserves report timing. |
| `reports[].resolvedAt` | string / yes | `null` | Gives the resolution time when one exists. |
| `reports[].resolutionNotes` | string / yes | `null` | Includes the stored resolution explanation. |
| `reports[].resolver` | string / no | `"[REDACTED]"` | Always hides staff identity. |
| `reports[].resolvedBy` | null / yes | `null` | Internal staff identifier is never exported. |
| `reports[]._redacted` | boolean / no | `true` | Marks staff/counterpart data as masked. |
| `reports[]._reason` | string / no | `"counterpart_privacy"` | Explains why that identity is absent. |
| `moderationLogs[].id` | string / no | `"m-123"` | Identifies the account’s moderation record. |
| `moderationLogs[].confessionId` | string / yes | `"c-123"` | Connects the record when a confession is associated. |
| `moderationLogs[].moderationScore` | number / no | `0.25` | Exports the stored score for the account’s own record. |
| `moderationLogs[].moderationFlags` | array / no | `["spam"]` | Exports stored moderation categories, not prompts or raw signals. |
| `moderationLogs[].moderationStatus` | string / no | `"flagged"` | Reports the moderation outcome. |
| `moderationLogs[].createdAt` | string / no | `"2026-01-01T00:00:00.000Z"` | Preserves record timing. |
| `moderationLogs[].reviewedAt` | string / yes | `null` | Gives the review time when one exists. |
| `moderationLogs[].reviewNotes` | string / yes | `null` | Includes stored reviewer notes. |
| `moderationLogs[].reviewedBy` | string / no | `"[REDACTED]"` | Always hides reviewer identity. |
| `moderationLogs[]._redacted` | boolean / no | `true` | Marks reviewer information as masked. |
| `moderationLogs[]._reason` | string / no | `"counterpart_privacy"` | Explains why the reviewer identity is absent. |

## `confessions.csv`

CSV columns match the fields from `confessions[]` in the manifest:
`id`, `message`, `gender`, `created_at`, `view_count`, `isAnchored`,
`stellarTxHash`, `_redacted`, `_reason`, `deletedAt`, `moderationStatus`, and
`metadata`. Because a redacted row has fewer fields than a visible row, the
header contains the union of keys across rows; cells absent from an individual
row are blank. Nested metadata is serialized as JSON. Text values are quoted
and embedded quotes are escaped.

Example (synthetic only):

```csv
id,message,gender,created_at,_redacted,_reason
c-123,"[REDACTED: Content was deleted]",,2026-01-01T00:00:00.000Z,true,deleted
```

The archive contains no real identifiers in this example. Internal secret
names, authentication credentials, private keys, deleted content, and staff or
reporter identities are not disclosed.

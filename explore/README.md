# Moraine Lake player (Issue #25)

Run `npm ci`, `npm test` and `npm start` in this directory. Open
`http://127.0.0.1:4173/explore/moraine-lake`. Node 20 or later is required.

The public page runs an interactive, stylized 3D preview. A same-origin service
checks the website's existing `userInfo` session with the account API before
granting access. The cookie itself never grants access. Provide the public account
API URL with `VEETEE_ACCOUNT_URL` if different from the default. The player uses
private, server-side pass records and verifies the signed-in account and expiry
on every protected resource request. Legacy membership plans do not grant access.

## Pass and content configuration

Set `VEETEE_PASS_FILE` to a private JSON file maintained by a trusted operator or
a future checkout integration. Update it via an atomic replacement and use UTC
ISO 8601 timestamps. Omit it to keep pass features locked. Example record:

```json
[
  {
    "product": "single-trip-pass",
    "memberId": "account-id-from-VEETEE",
    "sceneId": "moraine-lake",
    "status": "active",
    "startsAt": "2030-01-01T00:00:00Z",
    "expiresAt": "2030-01-31T00:00:00Z"
  }
]
```

Set `VEETEE_PRIVATE_SCENES` to a private directory outside every public webroot
with the approved files:

- `moraine-lake-hd.spz`, a Spark-compatible Gaussian splat aligned to the player camera
- `moraine-lake-offline.zip`, the offline pack
- `moraine-lake-guide-en.mp3`, `moraine-lake-guide-fr.mp3`, and `moraine-lake-guide-zh.mp3`, the audio guide tracks

The guide shows a text transcript when a track is absent. Saved viewpoints are
per account and per browser. Headset mode requires a compatible WebXR browser.

## Release and QA

Use a loopback Node listener and pass the following paths to it on the same
host as login. Keep the existing Explore landing page and mobile routing in place.

```nginx
location = /explore/moraine-lake { proxy_pass http://127.0.0.1:4173; }
location ^~ /explore/moraine-lake/ { proxy_pass http://127.0.0.1:4173; }
location ^~ /explore/player/ { proxy_pass http://127.0.0.1:4173; }
```

With approved scene assets and QA accounts, verify the following on desktop
and mobile:

| State | Expected result |
| --- | --- |
| Guest | Public 3D view loads. Save and Guide open registration. Premium tools offer sign-in or pricing. |
| Signed in, free | Saving works and guide is accessible. All three premium tools open pricing. |
| Signed in, valid pass | Pass badge shows the remaining days. Premium tools are unlocked. |
| Expired or revoked pass | Premium resources return 403 on the next request. The public view remains available. |

The existing pricing button sends visitors to login. The production checkout
still needs to issue verified pass grants. The repo does not bundle the paid
scene, offline pack, or audio tracks.

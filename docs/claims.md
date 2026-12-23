# Claims ledger

Every factual statement about the product on a page has a row. Code wins over text.
Checked by `npm run check:claims` (`scripts/check-claims.mjs`); not-live rows are listed by `npm run list:not-live`.

Columns:

- **claim**: the statement as the page makes it.
- **page anchor**: `route#id` (needs a built `dist/client/<route>.html` containing `id="<id>"`).
- **source**: `` `path:line` ``. A path starting with `../` points into a sibling repo (checked only when that repo exists);
  any other path is relative to this repo. Line must be within the file.
- **status**: `live` or `not-live` (the page words it as «після запуску функції», or hides it behind an `add when live` marker).

| claim | page anchor | source | status |
|---|---|---|---|
| Client, independent master, salon master and salon admin can delete their account in the app; a salon owner can once no active salon remains (first «Видалити салон» per salon) | delete-account#app | `../beautica-mobile/lib/features/auth/presentation/auth_selectors.dart:152` | live |
| «Акаунт» → «Видалити акаунт» is the last row of the account page | delete-account#app | `../beautica-mobile/lib/features/settings/presentation/settings_screen.dart:500` | live |
| Row label is «Видалити акаунт» | delete-account#app | `../beautica-mobile/lib/l10n/app_uk.arb:3218` | live |
| Salon owner sees «Видалити салон» per salon; «Видалити акаунт» appears only after every salon is deleted (backend 409 OWNER_HAS_ACTIVE_SALONS / OWNER_SALON_HAS_STAFF otherwise) | delete-account#app | `../beautica-mobile/lib/features/settings/presentation/settings_screen.dart:548` | live |
| Client path starts at the hub row «Акаунт» | delete-account#app | `../beautica-mobile/lib/features/home/presentation/client_settings_hub_screen.dart:187` | live |
| Salon admin opens settings from the profile tune button | delete-account#app | `../beautica-mobile/lib/features/salon/presentation/admin_own_profile_screen.dart:357` | live |
| Client with more than 50 future bookings must cancel some first | delete-account#app | `../beautica-backend/src/main/java/com/beautica/user/ClientAccountDeletionService.java:79` | live |
| Master with more than 500 future bookings must cancel some first | delete-account#app | `../beautica-backend/src/main/java/com/beautica/user/StaffAccountSelfDeletionService.java:74` | live |
| Reply to a deletion request within 30 calendar days (policy commitment, no code behind it) | delete-account#request | `src/content/legal/uk/privacy.md:238` | live |
| Guest can cancel a booking until 2 hours before it starts | l/cancel#st-closed | `../beautica-backend/src/main/java/com/beautica/config/BookingSmsProperties.java:46` | live |
| After that window the cancel is refused (422) and the guest is told to contact the master | l/cancel#st-closed | `../beautica-backend/src/main/java/com/beautica/booking/service/BookingCancellationService.java:150` | live |
| A used or unknown cancel link answers 404 («вже використано або недійсне») | l/cancel#st-notfound | `../beautica-backend/src/main/java/com/beautica/booking/controller/PublicBookingController.java:293` | live |
| SMS invite link to /invite/accept?token= (opens in the app) | l/invite#main | `../beautica-backend/src/main/java/com/beautica/auth/InviteService.java:400` | live |
| Booking email links to /bookings/{id} (details in the app) | l/booking#main | `../beautica-backend/src/main/java/com/beautica/notification/service/NotificationService.java:638` | live |
| Review email links to /bookings/{id}/review (review left in the app) | l/review#main | `../beautica-backend/src/main/java/com/beautica/notification/service/NotificationService.java:625` | live |
| Guest cancel SMS/email links to /c/{token} (short alias; the old /book/cancel/{token} links keep working) | l/cancel#main | `../beautica-backend/src/main/java/com/beautica/booking/service/GuestCancelUrlBuilder.java:21` | live |
| Guest booking: consent + policy version are stored with the booking | privacy#guest | `../beautica-backend/src/main/java/com/beautica/booking/domain/GuestConsent.java:13` | live |
| Guest booking: Turnstile bot check before the SMS code is sent | privacy#guest | `../beautica-backend/src/main/java/com/beautica/auth/turnstile/TurnstileVerifier.java:78` | live |
| Guest booking: up to 10 services in one visit | privacy#guest | `../beautica-backend/src/main/java/com/beautica/booking/service/SlotCalculationService.java:102` | live |
| Guest booking: the booked master / salon sees the guest's name, surname AND phone (USER DECISION 2026-10-22; the backend DTO still omits the phone, see BookingDetailResponse:89 — backend change owed) | privacy#guest | `../beautica-backend/src/main/java/com/beautica/booking/dto/BookingDetailResponse.java:89` | not-live |
| Guest booking: the calendar offers today up to 730 days (2 years) ahead (the API refuses later dates) | src:src/scripts/booking/calendar.ts#WINDOW_DAYS = 730 | `../beautica-backend/src/main/java/com/beautica/common/BookingWindow.java:44` | live |
| Guest booking: at most 10 services can be ticked for one visit (the 11th tap is ignored) | src:src/scripts/booking/app.ts#st.picked.size >= 10 | `../beautica-backend/src/main/java/com/beautica/booking/service/SlotCalculationService.java:102` | live |
| Guest booking: the optional comment for the master holds at most 500 characters (the app's limit; the API accepts 1000) | src:src/components/book/BookingFlow.astro#maxlength="500" | `../beautica-mobile/lib/features/booking/presentation/booking_confirm_screen.dart:148` | live |
| Guest booking: privacy page states the same 2-hour cancel rule | privacy#guest | `../beautica-backend/src/main/java/com/beautica/config/BookingSmsProperties.java:46` | live |
| Analytics (privacy § 4): the site sets no cookie, also after interactions (guarded by tests/analytics.test.mjs «no cookies, ever») | privacy#analytics | `tests/analytics.test.mjs:182` | live |
| Analytics (privacy § 4): page addresses are sent without parameters after «?» and without the fragment (Umami `data-exclude-search` / `-hash`; guarded by tests/analytics.test.mjs «loader timing and attributes») | privacy#analytics | `src/scripts/analytics.ts:27` | live |
| Analytics (privacy § 4): on personal-link pages (invite, booking, cancel) no analytics script is loaded (guarded by tests/analytics.test.mjs «token routes and malformed token paths» and tests/headers-seo.test.mjs «deeper token paths») | privacy#analytics | `tests/analytics.test.mjs:62` | live |
| Analytics (privacy § 4): events carry no name, phone, SMS code, e-mail or booking number, only the README § 10 props (guarded by tests/track-allowlist.test.mjs) | privacy#analytics | `tests/track-allowlist.test.mjs:68` | live |
| Analytics (privacy § 4): a booking attempt blocked by the provider is counted as `booking_error` with the code «blocked» (a fixed word, no phone, name or slug; generic failures stay «other»; guarded by tests/book-blocked.test.mjs) | privacy#analytics | `src/scripts/booking/app.ts:770` | live |
| Analytics (privacy § 4): «link opened» records only the referrer's host name (no path or query), empty for own site or direct visits | privacy#analytics | `src/scripts/booking/channel.ts:27` | live |
| Guest review: the comment holds at most 2000 characters (same limit as the API's review comment) | src:src/components/book/ReviewFlow.astro#const MAX = 2000 | `../beautica-backend/src/main/java/com/beautica/review/dto/CreateReviewRequest.java:27` | live |
| Guest review: other clients see the review under a short name like «Олена К.» (the public review shows a display name) | src:src/i18n/uk.json#"publishedPre" | `../beautica-backend/src/main/java/com/beautica/review/dto/SalonReviewResponse.java:41` | not-live |
| Guest review: the phone is not shown to other clients (the public review DTO has no phone field) | src:src/i18n/uk.json#"publishedPost" | `../beautica-backend/src/main/java/com/beautica/review/dto/SalonReviewResponse.java:41` | not-live |
| Guest review: the opt-out stops only the review-request SMS, bookings and reminders stay (backend 402 not built yet) | src:src/i18n/uk.json#"optoutText" | `../docs/website-phases/phase-019-guest-review-page.md:22` | not-live |
| Guest review: a used, unknown or expired link gets one neutral page, a used one is told apart only by «Відгук уже надіслано» | src:src/i18n/uk.json#"invalidH" | `../beautica-backend/src/main/java/com/beautica/review/invite/service/GuestReviewService.java:76` | live |
| Booking blocked by the provider: the guest sees only «Запис до цього майстра/салону зараз недоступний», no hint of a block (409 `data.code` BOOKING_UNAVAILABLE, master + salon wording; backend 398) | src:src/i18n/uk.json#"blockedSalon": "Запис до цього салону зараз недоступний" | `../beautica-backend/src/main/java/com/beautica/common/exception/BookingUnavailableException.java:23` | live |
| Reports (terms §7, privacy §2): the report comment holds at most 500 characters | privacy#data | `../beautica-backend/src/main/java/com/beautica/moderation/dto/CreateReportRequest.java:39` | live |
| Reports (terms §7): reportable content = review, client review, portfolio photo, master/salon profile, client profile; reporting your own content is refused | terms#prohibited | `../docs/backend-phases/phase-395-ugc-content-reports.md:22` | live |
| Reports (terms §7): every signed-in role may report; guests without an account write to support | terms#prohibited | `../docs/backend-phases/phase-395-ugc-content-reports.md:38` | live |
| Reports (terms §7): reasons are spam, offensive, harassment, false info, sexual content, other (app labels «Спам або реклама», «Образливий зміст», «Переслідування або погрози», «Неправдива інформація», «Відвертий або сексуальний зміст», «Інше») | terms#prohibited | `../beautica-mobile/lib/l10n/app_uk.arb:7439` | live |
| Reports (terms §7): the button in the app is «Поскаржитися» (on a photo «Поскаржитися на фото», on a client «Поскаржитися на клієнта») | terms#prohibited | `../beautica-mobile/lib/l10n/app_uk.arb:7533` | live |
| Reports (terms §7): the report is anonymous, the author is not told who reported | terms#prohibited | `../beautica-mobile/lib/l10n/app_uk.arb:7475` | live |
| Reports (privacy §2): the team e-mail carries only report number, target type and id, reason and reporter id, never the comment or the review text | privacy#data | `../docs/backend-phases/phase-395-ugc-content-reports.md:35` | live |
| Moderation (terms §4): 3 different clients with a completed visit at that master or salon hide a review automatically (staff do not count) | terms#reviews | `../beautica-backend/src/main/resources/application.yml:827` | live |
| Moderation (terms §4): a hidden or removed review leaves public lists and the rating; the author still sees it in their own list; support can restore or remove | terms#reviews | `../docs/backend-phases/phase-396-ugc-moderation-takedown.md:28` | live |
| Moderation (terms §7): support can hide/remove, leave unchanged or restore; the author and the reporter are not told the outcome | terms#prohibited | `../docs/backend-phases/phase-396-ugc-moderation-takedown.md:40` | live |
| Moderation (privacy §8): resolved reports are kept while the target exists, then 1 year after it is gone | privacy#retention | `../beautica-backend/src/main/java/com/beautica/moderation/service/ContentReportRetentionService.java:45` | live |
| Moderation (privacy §8): when the reporter deletes the account the report loses the identifier and the comment | privacy#retention | `../docs/backend-phases/phase-396-ugc-moderation-takedown.md:95` | live |
| Blocks (terms §6): only independent master, salon owner and salon admin block (a salon block covers the whole salon); salon master and client cannot | terms#providers | `../docs/backend-phases/phase-397-user-blocks-api.md:32` | live |
| Blocks (terms §6, privacy §2): registered client = blocked by account only; link guest = by keyed phone hash + last 4 digits; no raw phone stored | privacy#data | `../docs/backend-phases/phase-397-user-blocks-api.md:37` | live |
| Blocks (privacy §2): the block keeps a short label «Ім'я П.» (first name + surname initial) | privacy#data | `../beautica-backend/src/main/java/com/beautica/moderation/dto/BlockDisplayNames.java:28` | live |
| Blocks (terms §6): the blocked client is not told; the booking attempt answers «Запис до цього майстра/салону зараз недоступний» (409 BOOKING_UNAVAILABLE) | terms#providers | `../beautica-backend/src/main/java/com/beautica/common/exception/BookingUnavailableException.java:17` | live |
| Blocks (terms §3, §6): a new block declines every future confirmed visit of that client in scope (status «Скасовано»), neutral notice, no reason; past visits and reviews stay | terms#bookings | `../beautica-backend/src/main/java/com/beautica/booking/service/BookingService.java:2318` | live |
| Blocks (privacy §3, §8): a guest erase request renames the block to «Гість» and keeps the hash; the 12-month anonymisation does not touch blocks | privacy#retention | `../beautica-backend/src/main/java/com/beautica/booking/retention/GuestPiiAnonymisationService.java:304` | live |
| Blocks (privacy §8): a block disappears on unblock, on deletion of the blocking master/salon or of the blocked account (cascade) | privacy#retention | `../beautica-backend/src/main/resources/db/migration/V210__client_blocks.sql:17` | live |
| Guest review (terms §4, privacy §2): published name is first name + surname initial, «Гість» when nothing usable is left | privacy#data | `../beautica-backend/src/main/java/com/beautica/booking/retention/GuestPii.java:13` | live |
| Guest review invite (privacy §3): one SMS per visit, 2 hours after «Виконано», never 21:00-09:00 Kyiv (then 10:00), dropped 72 hours after its planned time (backend 400 not built yet) | privacy#guest | `../docs/backend-phases/phase-400-guest-review-invite-send.md:25` | not-live |
| Guest review invite (privacy §3): only link guests who accepted this policy version and did not opt out; walk-ins and app bookings never (backend 400 not built yet) | privacy#guest | `../docs/backend-phases/phase-400-guest-review-invite-send.md:20` | not-live |
| Guest review invite (privacy §3): link valid 14 days from sending, review can be sent once (backend 400/401 not built yet) | privacy#guest | `../docs/backend-phases/phase-400-guest-review-invite-send.md:28` | not-live |
| Guest review (privacy §3): comment up to 2000 characters, Turnstile on the review page | privacy#guest | `../beautica-backend/src/main/java/com/beautica/review/invite/dto/GuestReviewItemRequest.java:30` | live |
| Guest review opt-out (privacy §3, §8): only the keyed hash of the phone is kept, indefinitely; the page button works 30 days after sending (hash kept: backend 401; erase rules: backend 402 not built yet) | privacy#guest | `../beautica-backend/src/main/java/com/beautica/review/invite/service/GuestReviewService.java:122` | live |
| Guest review opt-out (privacy §3): the button text on the review page is «Не надсилати мені такі СМС» (uk.json review.optOut) | privacy#guest | `src/i18n/uk.json:138` | live |
| Guest review (privacy §4): the review page /r/{token} loads no analytics script | privacy#analytics | `src/components/Layout.astro:42` | live |
| Guest review erase (privacy §3, §8): names in guest reviews become «Гість» on anonymisation or erase; the opt-out hash stays unless support is asked to lift it (backend 402 not built yet) | privacy#retention | `../docs/backend-phases/phase-402-guest-review-retention.md:17` | not-live |
| Guest review invite rows (privacy §8): deleted 30 days after expiry, consumption or another final status (backend 402 not built yet) | privacy#retention | `../docs/backend-phases/phase-402-guest-review-retention.md:22` | not-live |
| Telegram (opt-in, guests): the 24 h reminder can go to Telegram | privacy#guest | `../beautica-backend/src/main/java/com/beautica/notification/channel/GuestMessageKind.java:16` | live |
| Telegram (opt-in, guests): the 2 h reminder can go to Telegram | privacy#guest | `../beautica-backend/src/main/java/com/beautica/notification/channel/GuestMessageKind.java:17` | live |
| Telegram (opt-in, guests): a cancellation by the master / salon can go to Telegram | privacy#guest | `../beautica-backend/src/main/java/com/beautica/notification/channel/GuestMessageKind.java:18` | live |
| Telegram (opt-in, guests): a reschedule by the master / salon can go to Telegram | privacy#guest | `../beautica-backend/src/main/java/com/beautica/notification/channel/GuestMessageKind.java:23` | live |
| Telegram (opt-in, guests): the review invitation can go to Telegram; these seven are ALL the guest kinds, so only the phone code is SMS-only (it never reaches the router) and the guest's own cancellation sends no guest message | privacy#guest | `../beautica-backend/src/main/java/com/beautica/notification/channel/GuestMessageKind.java:24` | live |
| Telegram (opt-in, guests): the booking confirmation with the cancel link can go to Telegram (2026-11-04) | privacy#guest | `../beautica-backend/src/main/java/com/beautica/notification/channel/GuestMessageKind.java:12` | live |
| Telegram (opt-in, guests): the confirmation of a booking the master / salon made for the guest can go to Telegram (2026-11-04) | privacy#guest | `../beautica-backend/src/main/java/com/beautica/notification/channel/GuestMessageKind.java:14` | live |
| Telegram link is keyed by an HMAC-SHA-256 of the phone | privacy#guest | `../beautica-backend/src/main/java/com/beautica/common/security/PhoneHasher.java:29` | live |
| Telegram link row holds the phone hash and no raw phone (the number shared in the bot is compared once and discarded) | privacy#guest | `../beautica-backend/src/main/java/com/beautica/notification/telegram/link/TelegramLink.java:42` | live |
| Telegram link is deleted with the guest data 12 months after the last visit | privacy#retention | `../beautica-backend/src/main/resources/application.yml:832` | live |
| Telegram link is deleted 12 months after the bot was blocked (phase 409 D2, NOT SHIPPED: release gate) | privacy#retention | `../docs/backend-phases/phase-409-telegram-retention-erasure.md:20` | not-live |
| Telegram link codes are deleted at most 2 days after they expire: 1 day past expiry, daily job (phase 409 D4, NOT SHIPPED: release gate) | privacy#retention | `../docs/backend-phases/phase-409-telegram-retention-erasure.md:25` | not-live |
| In-app crash reports are on by default (opt-out switch) | privacy#data | `../beautica-mobile/lib/core/diagnostics/install_id.dart:93` | live |
| In-app crash reports: no screenshots, no default PII | privacy#data | `../beautica-mobile/lib/core/diagnostics/crash_reporting.dart:201` | live |
| In-app crash reports: emails, phones, tokens, SMS codes, long numbers are redacted before sending; request URLs reduced to a path without query | privacy#data | `../beautica-mobile/lib/core/diagnostics/crash_scrubber.dart:134` | live |
| In-app crash reports: the install ID is random, rotates when reporting is switched off and on, and is sent only to Sentry (never to our backend) | privacy#data | `../beautica-mobile/lib/core/diagnostics/install_id.dart:81` | live |
| In-app crash reports: IP storage off in Sentry, 30-day retention (Sentry free plan; mobile phase 410 M1, done 2026-11-05) | privacy#data | `../docs/mobile-phases/phase-410-R.3-crash-reporting.md:102` | live |
| In-app crash reports: the opt-out switch is labelled «Надсилати звіти про збої» | privacy#data | `../beautica-mobile/lib/l10n/app_uk.arb:2989` | live |
| In-app crash reports: the switch is on the «Акаунт» page (menu → «Акаунт» → switch; integration test covers client and independent master) | privacy#data | `../beautica-mobile/lib/l10n/app_uk.arb:2957` | live |
| In-app crash reports: menu → «Акаунт» → switch «Надсилати звіти про збої» works for a client and an independent master | privacy#data | `../beautica-mobile/integration_test/crash_reports_toggle_flow_test.dart:104` | live |
| In-app crash reports: menu → «Акаунт» → switch «Надсилати звіти про збої» works for an independent master (via its menu) | privacy#data | `../beautica-mobile/integration_test/crash_reports_toggle_flow_test.dart:166` | live |
| Sentry transfer mechanism: Functional Software, Inc. is self-certified under the EU-U.S. Data Privacy Framework; Standard Contractual Clauses (Decision 2021/914) are the fallback (sentry.io/privacy + DPA 5.1.0 at sentry.io/legal/dpa, verified 2026-11-05) | privacy#transfers | `../docs/website-phases/phase-028-privacy-crash-diagnostics.md:34` | live |
| 21 category icons: «Масаж і догляд за тілом» is the 21st, shown with the app's own icon (guarded by tests/booking-lib.test.mjs «category icon files (21)») | src:src/lib/categoryIcon.ts#"масаж і догляд за тілом": "body_massage" | `../beautica-mobile/lib/core/icons/category_icons.dart:181` | live |
| SMS provider is SMSClub (OTP codes and the staff invite SMS) | privacy#recipients | `../beautica-backend/src/main/java/com/beautica/config/SmsClubProperties.java:24` | live |
| Booking SMS/Telegram messages go only to guests (registered users get booking notices in the app and by email) | privacy#data | `../beautica-backend/src/main/java/com/beautica/notification/channel/GuestMessageKind.java:9` | live |
| Privacy 2.2 (W051): guests and walk-ins are rated by phone: a provider can rate a client without an account, keyed to the phone (E.164) the client gave or the provider typed | privacy#data | `../docs/specs/client.md:146` | live |
| Privacy 2.2 (W051): providers see comments about a client anonymously (no author, visit month only) on the client card; the client sees them only through a support data-access request | privacy#recipients | `../docs/specs/support-legal.md:104` | live |
| Privacy 2.2 (W051): guest and walk-in ratings are deleted when the guest data is anonymised (12 months after the visit) | privacy#retention | `../docs/specs/reviews.md:61` | live |
| Landing (phase 056, text 2026-12-04): the app lets clients see a master's portfolio works («Портфоліо») | index#main | `../beautica-mobile/lib/l10n/app_uk.arb:1393` | live |
| Landing (phase 056, text 2026-12-04): clients see free hours for booking («Вільний час») | index#main | `../beautica-mobile/lib/l10n/app_uk.arb:4493` | live |
| Landing (phase 056, text 2026-12-04): the app finds masters and salons in the user's search | index#main | `../beautica-mobile/lib/l10n/app_uk.arb:4141` | live |
| Landing (phase 056): clients see reviews of masters and can book online | index#main | `../beautica-backend/src/main/java/com/beautica/review/controller/ReviewController.java:61` | live |
| Landing (phase 056, text 2026-12-04): masters and salons take online bookings through a shareable booking link, with a schedule and a client list in the same app | index#main | `../beautica-mobile/lib/l10n/app_uk.arb:7273` | live |
| Home (071) and B2B: a client gets a reminder 24 hours and again 2 hours before the visit | index#h-why | `../beautica-backend/src/main/java/com/beautica/notification/service/ReminderKind.java:17` | live |
| Home (071) and B2B: the 2 h reminder (sweep window) of the same reminder kinds | index#h-why | `../beautica-backend/src/main/java/com/beautica/notification/service/ReminderKind.java:18` | live |
| Home (071): in the app a client sees only a master's free hours and confirms the booking («Вільний час», «Підтвердити») | index#h-hs | `../beautica-mobile/lib/l10n/app_uk.arb:4493` | live |
| Home (071): a master or salon sees the booking in the calendar with the time and the service (3-day calendar) | index#h-hs | `../docs/specs/booking.md:68` | live |
| Home (071): booking by a master's link works with a 6-digit SMS code | index#h-why | `../docs/specs/guest-booking.md:45` | live |
| Home (071): the app keeps a client's bookings, past visits and favourite masters («Улюблені») | index#h-why | `../docs/specs/favorites.md:16` | live |
| Home (071): a client reviews a master after the visit (booking completed or elapsed) | index#h-why | `../docs/specs/reviews.md:33` | live |
| Home (071): a master/salon gets a «Новий запис» notification (in-app + push) for a new booking | index#h-why | `../docs/specs/notifications.md:90` | live |
| B2B: schedule = a weekly template, per-date overrides (custom hours or day off), per-date extra hours; clients see only free time | dlia-maistriv#h-feat | `../docs/specs/schedule.md:30` | live |
| B2B: a day has working windows minus breaks (interval day) | dlia-maistriv#h-feat | `../docs/specs/schedule.md:33` | live |
| B2B: the master calendar shows a day, 3 days or a week | dlia-maistriv#h-feat | `../beautica-mobile/lib/l10n/app_uk.arb:7847` | live |
| B2B: the master and the salon each have their own booking link to put in Instagram | dlia-maistriv#h-feat | `../docs/specs/guest-booking.md:32` | live |
| B2B: link is for independent masters and salon owners/admins (salon link per active salon) | dlia-maistriv#h-feat | `../docs/specs/guest-booking.md:33` | live |
| B2B: the «Клієнти» list shows the next visit and the visit history by month; the master sees client names, the phone only the independent master, salon owner and admin | dlia-maistriv#h-feat | `../docs/specs/client.md:61` | live |
| B2B: the phone is shown only to the independent master, salon owner and salon admin, never to a salon master | dlia-maistriv#h-faq | `../docs/specs/client.md:65` | live |
| B2B: a client list holds the owner's own client base: the master sees own schedule and client names, phones only the owner and salon admin (a2) | dlia-maistriv#h-faq | `../docs/specs/guest-booking.md:153` | live |
| B2B: «Вільні години для Stories» shares free times as an Instagram Stories picture with a ready caption (the in-app «Вільні години») | dlia-maistriv#h-feat | `../docs/specs/guest-booking.md:190` | live |
| B2B: «Вільні години» (the Stories share) exists in the app | dlia-maistriv#h-feat | `../beautica-mobile/lib/l10n/app_uk.arb:8053` | live |
| B2B: a client sees their bookings, past visits and favourite masters in the app and can rebook from the wish list | dlia-maistriv#h-faq | `../docs/specs/favorites.md:46` | live |
| B2B: favourites tab and wish list for a client | dlia-maistriv#h-faq | `../docs/specs/favorites.md:16` | live |
| B2B: a guest books through the master link without the app: name, phone, SMS code (Turnstile + consent) | dlia-maistriv#h-faq | `../docs/specs/guest-booking.md:45` | live |
| B2B: the salon owner invites admins and masters, manages team schedules and sees the bookings of the whole salon (team card) | dlia-maistriv#h-feat | `../docs/specs/salon.md:16` | live |
| B2B: the salon owner invites admins and masters, manages team schedules and bookings | dlia-maistriv#h-faq | `../docs/specs/salon.md:16` | live |
| B2B: the salon has its own booking link | dlia-maistriv#h-faq | `../docs/specs/guest-booking.md:33` | live |
| B2B: iOS version expected in February–March 2027 (user decision 2026-12-04, no code; the page words it as an expectation, Google Play today) | dlia-maistriv#h-faq | `../docs/specs/app-release.md:43` | live |
| Guide (064): Search filters masters and salons by place (city, district), category, price and rating; the list can be re-sorted (rating, price, reviews) | porady/yak-zapysatysia-do-maistra-onlain#search | `../docs/specs/search.md:31` | live |
| Guide (064): Search filters masters and salons by place (city, district), category, price and rating; the list can be re-sorted (rating, price, reviews) | porady/zapys-na-manikiur-onlain#steps | `../docs/specs/search.md:31` | live |
| Guide (064): Search filters masters and salons by place (city, district), category, price and rating; the list can be re-sorted (rating, price, reviews) | porady/oformlennia-briv-zapys-onlain#steps | `../docs/specs/search.md:31` | live |
| Guide (064): Search filters masters and salons by place (city, district), category, price and rating; the list can be re-sorted (rating, price, reviews) | porady/naroshchuvannia-viy-zapys-onlain#steps | `../docs/specs/search.md:31` | live |
| Guide (064): Search filters masters and salons by place (city, district), category, price and rating; the list can be re-sorted (rating, price, reviews) | porady/zapys-do-perukaria-onlain#steps | `../docs/specs/search.md:31` | live |
| Guide (064): Search filters masters and salons by place (city, district), category, price and rating; the list can be re-sorted (rating, price, reviews) | porady/zapys-do-vizazhysta-onlain#steps | `../docs/specs/search.md:31` | live |
| Guide (064): Search filters masters and salons by place (city, district), category, price and rating; the list can be re-sorted (rating, price, reviews) | porady/yak-obraty-maistra-manikiuru#convenient | `../docs/specs/search.md:31` | live |
| Guide (064): Search sort values: rating, price up/down, number of reviews | porady/yak-zapysatysia-do-maistra-onlain#search | `../docs/specs/search.md:32` | live |
| Guide (064): Search sort values: rating, price up/down, number of reviews | porady/yak-obraty-maistra-manikiuru#convenient | `../docs/specs/search.md:32` | live |
| Guide (064): A master card shows the price as «від» (the lowest price among the master's services) | porady/yak-obraty-maistra-manikiuru#compare | `../docs/specs/search.md:40` | live |
| Guide (064): A master card shows the price as «від» (the lowest price among the master's services) | porady/zapys-na-manikiur-onlain#price | `../docs/specs/search.md:40` | live |
| Guide (064): A master card shows the price as «від» (the lowest price among the master's services) | porady/oformlennia-briv-zapys-onlain#price | `../docs/specs/search.md:40` | live |
| Guide (064): A master card shows the price as «від» (the lowest price among the master's services) | porady/naroshchuvannia-viy-zapys-onlain#price | `../docs/specs/search.md:40` | live |
| Guide (064): A master card shows the price as «від» (the lowest price among the master's services) | porady/zapys-do-perukaria-onlain#color | `../docs/specs/search.md:40` | live |
| Guide (064): A master card shows the price as «від» (the lowest price among the master's services) | porady/zapys-do-vizazhysta-onlain#steps | `../docs/specs/search.md:40` | live |
| Guide (064): The app's «Портфоліо» shows a master's or salon's works on the profile | porady/yak-obraty-maistra-manikiuru#works | `../beautica-mobile/lib/l10n/app_uk.arb:1393` | live |
| Guide (064): The app's «Портфоліо» shows a master's or salon's works on the profile | porady/yak-zapysatysia-do-maistra-onlain#profile | `../beautica-mobile/lib/l10n/app_uk.arb:1393` | live |
| Guide (064): The app's «Портфоліо» shows a master's or salon's works on the profile | porady/zapys-na-manikiur-onlain#master | `../beautica-mobile/lib/l10n/app_uk.arb:1393` | live |
| Guide (064): The app's «Портфоліо» shows a master's or salon's works on the profile | porady/oformlennia-briv-zapys-onlain#master | `../beautica-mobile/lib/l10n/app_uk.arb:1393` | live |
| Guide (064): The app's «Портфоліо» shows a master's or salon's works on the profile | porady/naroshchuvannia-viy-zapys-onlain#master | `../beautica-mobile/lib/l10n/app_uk.arb:1393` | live |
| Guide (064): The app's «Портфоліо» shows a master's or salon's works on the profile | porady/zapys-do-perukaria-onlain#master | `../beautica-mobile/lib/l10n/app_uk.arb:1393` | live |
| Guide (064): The app's «Портфоліо» shows a master's or salon's works on the profile | porady/zapys-do-vizazhysta-onlain#master | `../beautica-mobile/lib/l10n/app_uk.arb:1393` | live |
| Guide (064): A client review needs a completed visit (booking COMPLETED, or its end time elapsed) | porady/yak-obraty-maistra-manikiuru#reviews | `../docs/specs/reviews.md:33` | live |
| Guide (064): A client review needs a completed visit (booking COMPLETED, or its end time elapsed) | porady/yak-zapysatysia-do-maistra-onlain#review | `../docs/specs/reviews.md:33` | live |
| Guide (064): A client review needs a completed visit (booking COMPLETED, or its end time elapsed) | porady/zapys-na-manikiur-onlain#master | `../docs/specs/reviews.md:33` | live |
| Guide (064): A client review needs a completed visit (booking COMPLETED, or its end time elapsed) | porady/zapys-na-manikiur-onlain#review | `../docs/specs/reviews.md:33` | live |
| Guide (064): A client review needs a completed visit (booking COMPLETED, or its end time elapsed) | porady/oformlennia-briv-zapys-onlain#master | `../docs/specs/reviews.md:33` | live |
| Guide (064): A client review needs a completed visit (booking COMPLETED, or its end time elapsed) | porady/naroshchuvannia-viy-zapys-onlain#master | `../docs/specs/reviews.md:33` | live |
| Guide (064): A client review needs a completed visit (booking COMPLETED, or its end time elapsed) | porady/zapys-do-perukaria-onlain#master | `../docs/specs/reviews.md:33` | live |
| Guide (064): A client review needs a completed visit (booking COMPLETED, or its end time elapsed) | porady/zapys-do-vizazhysta-onlain#master | `../docs/specs/reviews.md:33` | live |
| Guide (064): A client review needs a completed visit (booking COMPLETED, or its end time elapsed) | porady/zapys-do-vizazhysta-onlain#after | `../docs/specs/reviews.md:33` | live |
| Guide (064): A review rating is 1-5 with an optional comment | porady/yak-obraty-maistra-manikiuru#reviews | `../docs/specs/reviews.md:35` | live |
| Guide (064): A review rating is 1-5 with an optional comment | porady/yak-zapysatysia-do-maistra-onlain#review | `../docs/specs/reviews.md:35` | live |
| Guide (064): A review rating is 1-5 with an optional comment | porady/zapys-na-manikiur-onlain#review | `../docs/specs/reviews.md:35` | live |
| Guide (064): A review rating is 1-5 with an optional comment | porady/oformlennia-briv-zapys-onlain#feedback | `../docs/specs/reviews.md:35` | live |
| Guide (064): A review rating is 1-5 with an optional comment | porady/zapys-do-perukaria-onlain#feedback | `../docs/specs/reviews.md:35` | live |
| Guide (064): A review rating is 1-5 with an optional comment | porady/zapys-do-vizazhysta-onlain#after | `../docs/specs/reviews.md:35` | live |
| Guide (064): Reviews cannot be edited after sending | porady/yak-obraty-maistra-manikiuru#reviews | `../docs/specs/reviews.md:36` | live |
| Guide (064): Reviews cannot be edited after sending | porady/yak-zapysatysia-do-maistra-onlain#review | `../docs/specs/reviews.md:36` | live |
| Guide (064): Reviews cannot be edited after sending | porady/zapys-na-manikiur-onlain#review | `../docs/specs/reviews.md:36` | live |
| Guide (064): Reviews cannot be edited after sending | porady/oformlennia-briv-zapys-onlain#feedback | `../docs/specs/reviews.md:36` | live |
| Guide (064): Reviews cannot be edited after sending | porady/zapys-do-perukaria-onlain#feedback | `../docs/specs/reviews.md:36` | live |
| Guide (064): Reviews cannot be edited after sending | porady/zapys-do-vizazhysta-onlain#after | `../docs/specs/reviews.md:36` | live |
| Guide (064): After the visit the booking shows «Залишити відгук» | porady/yak-zapysatysia-do-maistra-onlain#review | `../beautica-mobile/lib/l10n/app_uk.arb:5110` | live |
| Guide (064): After the visit the booking shows «Залишити відгук» | porady/zapys-na-manikiur-onlain#review | `../beautica-mobile/lib/l10n/app_uk.arb:5110` | live |
| Guide (064): Each service has its own duration set by the master; slots offered fit that duration | porady/yak-zapysatysia-do-maistra-onlain#profile | `../docs/specs/services.md:16` | live |
| Guide (064): Each service has its own duration set by the master; slots offered fit that duration | porady/zapys-na-manikiur-onlain#time | `../docs/specs/services.md:16` | live |
| Guide (064): Each service has its own duration set by the master; slots offered fit that duration | porady/oformlennia-briv-zapys-onlain#time | `../docs/specs/services.md:16` | live |
| Guide (064): Each service has its own duration set by the master; slots offered fit that duration | porady/naroshchuvannia-viy-zapys-onlain#time | `../docs/specs/services.md:16` | live |
| Guide (064): Each service has its own duration set by the master; slots offered fit that duration | porady/zapys-do-perukaria-onlain#time | `../docs/specs/services.md:16` | live |
| Guide (064): Each service has its own duration set by the master; slots offered fit that duration | porady/zapys-do-vizazhysta-onlain#time | `../docs/specs/services.md:16` | live |
| Guide (064): Each service has its own duration set by the master; slots offered fit that duration | porady/yak-vesty-zapys-klientiv#durations | `../docs/specs/services.md:16` | live |
| Guide (064): Several services picked together become separate bookings (1 booking = 1 service) | porady/yak-zapysatysia-do-maistra-onlain#pick | `../docs/specs/booking.md:3` | live |
| Guide (064): Several services picked together become separate bookings (1 booking = 1 service) | porady/zapys-na-manikiur-onlain#time | `../docs/specs/booking.md:3` | live |
| Guide (064): Several services picked together become separate bookings (1 booking = 1 service) | porady/posylannia-dlia-zapysu-v-instagram#client | `../docs/specs/booking.md:3` | live |
| Guide (064): Several services picked together become separate bookings (1 booking = 1 service) | porady/zapys-do-perukaria-onlain#steps | `../docs/specs/booking.md:3` | live |
| Guide (064): Two services of one owner can be booked together; durations add up | porady/yak-zapysatysia-do-maistra-onlain#pick | `../docs/specs/services.md:49` | live |
| Guide (064): Two services of one owner can be booked together; durations add up | porady/zapys-na-manikiur-onlain#time | `../docs/specs/services.md:49` | live |
| Guide (064): Two services of one owner can be booked together; durations add up | porady/zapys-do-perukaria-onlain#steps | `../docs/specs/services.md:49` | live |
| Guide (064): «Записатись до майстра» starts a booking from the master profile | porady/yak-zapysatysia-do-maistra-onlain#pick | `../beautica-mobile/lib/l10n/app_uk.arb:4286` | live |
| Guide (064): «Записатись до майстра» starts a booking from the master profile | porady/zapys-na-manikiur-onlain#steps | `../beautica-mobile/lib/l10n/app_uk.arb:4286` | live |
| Guide (064): «Записатись до майстра» starts a booking from the master profile | porady/oformlennia-briv-zapys-onlain#steps | `../beautica-mobile/lib/l10n/app_uk.arb:4286` | live |
| Guide (064): «Записатись до майстра» starts a booking from the master profile | porady/naroshchuvannia-viy-zapys-onlain#steps | `../beautica-mobile/lib/l10n/app_uk.arb:4286` | live |
| Guide (064): «Записатись до майстра» starts a booking from the master profile | porady/zapys-do-perukaria-onlain#steps | `../beautica-mobile/lib/l10n/app_uk.arb:4286` | live |
| Guide (064): «Записатись до майстра» starts a booking from the master profile | porady/zapys-do-vizazhysta-onlain#steps | `../beautica-mobile/lib/l10n/app_uk.arb:4286` | live |
| Guide (064): «Вільний час» lists the free times of the master for the chosen service | porady/yak-zapysatysia-do-maistra-onlain#pick | `../beautica-mobile/lib/l10n/app_uk.arb:4493` | live |
| Guide (064): «Вільний час» lists the free times of the master for the chosen service | porady/zapys-na-manikiur-onlain#steps | `../beautica-mobile/lib/l10n/app_uk.arb:4493` | live |
| Guide (064): «Підтвердити» finishes the booking | porady/yak-zapysatysia-do-maistra-onlain#confirm | `../beautica-mobile/lib/l10n/app_uk.arb:4363` | live |
| Guide (064): «Підтвердити» finishes the booking | porady/zapys-na-manikiur-onlain#steps | `../beautica-mobile/lib/l10n/app_uk.arb:4363` | live |
| Guide (064): Every booking is created CONFIRMED at once: no approval step | porady/yak-zapysatysia-do-maistra-onlain#ways | `../docs/specs/booking.md:34` | live |
| Guide (064): Every booking is created CONFIRMED at once: no approval step | porady/yak-zapysatysia-do-maistra-onlain#confirm | `../docs/specs/booking.md:34` | live |
| Guide (064): Every booking is created CONFIRMED at once: no approval step | porady/posylannia-dlia-zapysu-v-instagram#client | `../docs/specs/booking.md:34` | live |
| Guide (064): Every booking is created CONFIRMED at once: no approval step | porady/yak-obraty-maistra-manikiuru#plan-b | `../docs/specs/booking.md:34` | live |
| Guide (064): «Записи» tab, «Майбутні» section lists upcoming bookings | porady/yak-zapysatysia-do-maistra-onlain#confirm | `../beautica-mobile/lib/l10n/app_uk.arb:4899` | live |
| Guide (064): «Записи» tab, «Майбутні» section lists upcoming bookings | porady/zapys-na-manikiur-onlain#steps | `../beautica-mobile/lib/l10n/app_uk.arb:4899` | live |
| Guide (064): «Записи» tab, «Майбутні» section lists upcoming bookings | porady/zapys-na-manikiur-onlain#prepare | `../beautica-mobile/lib/l10n/app_uk.arb:4899` | live |
| Guide (064): The «Улюблені» tab keeps favourite masters | porady/yak-zapysatysia-do-maistra-onlain#search | `../beautica-mobile/lib/l10n/app_uk.arb:11` | live |
| Guide (064): «Коментар для майстра» is an optional field on the booking screen | porady/yak-zapysatysia-do-maistra-onlain#confirm | `../beautica-mobile/lib/l10n/app_uk.arb:4562` | live |
| Guide (064): «Коментар для майстра» is an optional field on the booking screen | porady/oformlennia-briv-zapys-onlain#steps | `../beautica-mobile/lib/l10n/app_uk.arb:4562` | live |
| Guide (064): «Коментар для майстра» is an optional field on the booking screen | porady/naroshchuvannia-viy-zapys-onlain#steps | `../beautica-mobile/lib/l10n/app_uk.arb:4562` | live |
| Guide (064): «Коментар для майстра» is an optional field on the booking screen | porady/zapys-do-perukaria-onlain#steps | `../beautica-mobile/lib/l10n/app_uk.arb:4562` | live |
| Guide (064): «Коментар для майстра» is an optional field on the booking screen | porady/zapys-do-vizazhysta-onlain#steps | `../beautica-mobile/lib/l10n/app_uk.arb:4562` | live |
| Guide (064): «Коментар для майстра» is an optional field on the booking screen | porady/zapys-na-manikiur-onlain#prepare | `../beautica-mobile/lib/l10n/app_uk.arb:4562` | live |
| Guide (064): The client's booking comment is visible to the provider | porady/yak-zapysatysia-do-maistra-onlain#confirm | `../docs/specs/booking.md:87` | live |
| Guide (064): The client's booking comment is visible to the provider | porady/yak-vesty-zapys-klientiv#notes | `../docs/specs/booking.md:87` | live |
| Guide (064): The client's booking comment is visible to the provider | porady/oformlennia-briv-zapys-onlain#steps | `../docs/specs/booking.md:87` | live |
| Guide (064): The client's booking comment is visible to the provider | porady/naroshchuvannia-viy-zapys-onlain#steps | `../docs/specs/booking.md:87` | live |
| Guide (064): The client's booking comment is visible to the provider | porady/zapys-do-perukaria-onlain#steps | `../docs/specs/booking.md:87` | live |
| Guide (064): The client's booking comment is visible to the provider | porady/zapys-do-vizazhysta-onlain#steps | `../docs/specs/booking.md:87` | live |
| Guide (064): A booking starts at least 15 minutes ahead and at most 730 days (2 years) ahead | porady/yak-zapysatysia-do-maistra-onlain#pick | `../docs/specs/booking.md:44` | live |
| Guide (064): A booking starts at least 15 minutes ahead and at most 730 days (2 years) ahead | porady/zapys-na-manikiur-onlain#slot | `../docs/specs/booking.md:44` | live |
| Guide (064): A booking starts at least 15 minutes ahead and at most 730 days (2 years) ahead | porady/oformlennia-briv-zapys-onlain#after | `../docs/specs/booking.md:44` | live |
| Guide (064): A booking starts at least 15 minutes ahead and at most 730 days (2 years) ahead | porady/naroshchuvannia-viy-zapys-onlain#steps | `../docs/specs/booking.md:44` | live |
| Guide (064): A booking starts at least 15 minutes ahead and at most 730 days (2 years) ahead | porady/zapys-do-vizazhysta-onlain#steps | `../docs/specs/booking.md:44` | live |
| Guide (064): Slot list, bookable days and create use the same 15 min / 730 days bounds | porady/yak-zapysatysia-do-maistra-onlain#pick | `../docs/specs/schedule.md:43` | live |
| Guide (064): Slot list, bookable days and create use the same 15 min / 730 days bounds | porady/zapys-na-manikiur-onlain#slot | `../docs/specs/schedule.md:43` | live |
| Guide (064): A client can cancel or reschedule a booking until it has elapsed | porady/yak-obraty-maistra-manikiuru#plan-b | `../docs/specs/booking.md:43` | live |
| Guide (064): A client can cancel or reschedule a booking until it has elapsed | porady/yak-zapysatysia-do-maistra-onlain#change | `../docs/specs/booking.md:43` | live |
| Guide (064): A client can cancel or reschedule a booking until it has elapsed | porady/zapys-na-manikiur-onlain#change | `../docs/specs/booking.md:43` | live |
| Guide (064): A client can cancel or reschedule a booking until it has elapsed | porady/naroshchuvannia-viy-zapys-onlain#fill | `../docs/specs/booking.md:43` | live |
| Guide (064): A client can cancel or reschedule a booking until it has elapsed | porady/zapys-do-vizazhysta-onlain#change | `../docs/specs/booking.md:43` | live |
| Guide (064): A client can cancel or reschedule a booking until it has elapsed | porady/zapys-do-perukaria-onlain#feedback | `../docs/specs/booking.md:43` | live |
| Guide (064): A client can cancel or reschedule a booking until it has elapsed | porady/yak-vesty-zapys-klientiv#rules | `../docs/specs/booking.md:43` | live |
| Guide (064): The other party is notified when a client reschedules | porady/yak-zapysatysia-do-maistra-onlain#change | `../docs/specs/booking.md:46` | live |
| Guide (064): The other party is notified when a client reschedules | porady/zapys-na-manikiur-onlain#change | `../docs/specs/booking.md:46` | live |
| Guide (064): The other party is notified when a client reschedules | porady/yak-vesty-zapys-klientiv#rules | `../docs/specs/booking.md:46` | live |
| Guide (064): The other party is notified when a client reschedules | porady/zapys-do-vizazhysta-onlain#change | `../docs/specs/booking.md:46` | live |
| Guide (064): The provider is notified when a client cancels (cancel/reschedule rows of the notification matrix) | porady/yak-zapysatysia-do-maistra-onlain#change | `../docs/specs/notifications.md:25` | live |
| Guide (064): The provider is notified when a client cancels (cancel/reschedule rows of the notification matrix) | porady/zapys-na-manikiur-onlain#change | `../docs/specs/notifications.md:25` | live |
| Guide (064): The provider is notified when a client cancels (cancel/reschedule rows of the notification matrix) | porady/yak-vesty-zapys-klientiv#rules | `../docs/specs/notifications.md:25` | live |
| Guide (064): A client gets a reminder 24 hours and 2 hours before the visit | porady/yak-zapysatysia-do-maistra-onlain#reminders | `../beautica-backend/src/main/java/com/beautica/notification/service/ReminderKind.java:17` | live |
| Guide (064): A client gets a reminder 24 hours and 2 hours before the visit | porady/zapys-na-manikiur-onlain#change | `../beautica-backend/src/main/java/com/beautica/notification/service/ReminderKind.java:17` | live |
| Guide (064): A client gets a reminder 24 hours and 2 hours before the visit | porady/yak-vesty-zapys-klientiv#reminders | `../beautica-backend/src/main/java/com/beautica/notification/service/ReminderKind.java:17` | live |
| Guide (064): A client gets a reminder 24 hours and 2 hours before the visit | porady/posylannia-dlia-zapysu-v-instagram#client | `../beautica-backend/src/main/java/com/beautica/notification/service/ReminderKind.java:17` | live |
| Guide (064): A client gets a reminder 24 hours and 2 hours before the visit | porady/naroshchuvannia-viy-zapys-onlain#steps | `../beautica-backend/src/main/java/com/beautica/notification/service/ReminderKind.java:17` | live |
| Guide (064): A client gets a reminder 24 hours and 2 hours before the visit | porady/zapys-do-perukaria-onlain#feedback | `../beautica-backend/src/main/java/com/beautica/notification/service/ReminderKind.java:17` | live |
| Guide (064): A client gets a reminder 24 hours and 2 hours before the visit | porady/zapys-do-vizazhysta-onlain#change | `../beautica-backend/src/main/java/com/beautica/notification/service/ReminderKind.java:17` | live |
| Guide (064): The 2 h reminder of the same reminder kinds | porady/yak-zapysatysia-do-maistra-onlain#reminders | `../beautica-backend/src/main/java/com/beautica/notification/service/ReminderKind.java:18` | live |
| Guide (064): The 2 h reminder of the same reminder kinds | porady/yak-vesty-zapys-klientiv#reminders | `../beautica-backend/src/main/java/com/beautica/notification/service/ReminderKind.java:18` | live |
| Guide (064): The 2 h reminder of the same reminder kinds | porady/posylannia-dlia-zapysu-v-instagram#client | `../beautica-backend/src/main/java/com/beautica/notification/service/ReminderKind.java:18` | live |
| Guide (064): The 2 h reminder of the same reminder kinds | porady/zapys-do-vizazhysta-onlain#change | `../beautica-backend/src/main/java/com/beautica/notification/service/ReminderKind.java:18` | live |
| Guide (064): Guest reminders go by SMS or Telegram 24 h and 2 h before; the 2 h one is not sent 21:00-09:00 or when booked within 3 h | porady/yak-zapysatysia-do-maistra-onlain#reminders | `../docs/specs/guest-booking.md:77` | live |
| Guide (064): Guest reminders go by SMS or Telegram 24 h and 2 h before; the 2 h one is not sent 21:00-09:00 or when booked within 3 h | porady/yak-vesty-zapys-klientiv#reminders | `../docs/specs/guest-booking.md:77` | live |
| Guide (064): Guest reminders go by SMS or Telegram 24 h and 2 h before; the 2 h one is not sent 21:00-09:00 or when booked within 3 h | porady/posylannia-dlia-zapysu-v-instagram#client | `../docs/specs/guest-booking.md:77` | live |
| Guide (064): Guest reminders go by SMS or Telegram 24 h and 2 h before; the 2 h one is not sent 21:00-09:00 or when booked within 3 h | porady/zapys-na-manikiur-onlain#change | `../docs/specs/guest-booking.md:77` | live |
| Guide (064): Registered clients get the 24 h / 2 h reminder in the app and by email | porady/yak-zapysatysia-do-maistra-onlain#reminders | `../docs/specs/notifications.md:29` | live |
| Guide (064): Registered clients get the 24 h / 2 h reminder in the app and by email | porady/zapys-na-manikiur-onlain#change | `../docs/specs/notifications.md:29` | live |
| Guide (064): A guest can cancel until 2 hours before the start (link from the confirmation) | porady/yak-zapysatysia-do-maistra-onlain#change | `../beautica-backend/src/main/java/com/beautica/config/BookingSmsProperties.java:46` | live |
| Guide (064): A guest can cancel until 2 hours before the start (link from the confirmation) | porady/zapys-na-manikiur-onlain#change | `../beautica-backend/src/main/java/com/beautica/config/BookingSmsProperties.java:46` | live |
| Guide (064): Guest flow on the booking link: services, day, time, name + surname + phone + consent, 6-digit SMS code, confirm | porady/yak-zapysatysia-do-maistra-onlain#link | `../docs/specs/guest-booking.md:45` | live |
| Guide (064): Guest flow on the booking link: services, day, time, name + surname + phone + consent, 6-digit SMS code, confirm | porady/posylannia-dlia-zapysu-v-instagram#client | `../docs/specs/guest-booking.md:45` | live |
| Guide (064): Guest flow on the booking link: services, day, time, name + surname + phone + consent, 6-digit SMS code, confirm | porady/zapys-na-manikiur-onlain#steps | `../docs/specs/guest-booking.md:45` | live |
| Guide (064): Guest done screen: recap, add to calendar, cancel link, reminder-channel picker | porady/yak-zapysatysia-do-maistra-onlain#link | `../docs/specs/guest-booking.md:60` | live |
| Guide (064): Guest done screen: recap, add to calendar, cancel link, reminder-channel picker | porady/posylannia-dlia-zapysu-v-instagram#client | `../docs/specs/guest-booking.md:60` | live |
| Guide (064): A guest booking is created CONFIRMED (auto-approved) | porady/yak-zapysatysia-do-maistra-onlain#link | `../docs/specs/guest-booking.md:53` | live |
| Guide (064): A guest booking is created CONFIRMED (auto-approved) | porady/posylannia-dlia-zapysu-v-instagram#client | `../docs/specs/guest-booking.md:53` | live |
| Guide (064): Days with no free slots are greyed on the calendar | porady/yak-zapysatysia-do-maistra-onlain#pick | `../docs/specs/guest-booking.md:47` | live |
| Guide (064): Days with no free slots are greyed on the calendar | porady/posylannia-dlia-zapysu-v-instagram#client | `../docs/specs/guest-booking.md:47` | live |
| Guide (064): Days with no free slots are greyed on the calendar | porady/zapys-na-manikiur-onlain#steps | `../docs/specs/guest-booking.md:47` | live |
| Guide (064): Schedule: a day with no schedule has no slots and is greyed | porady/yak-zapysatysia-do-maistra-onlain#pick | `../docs/specs/schedule.md:93` | live |
| Guide (064): Schedule: a day with no schedule has no slots and is greyed | porady/posylannia-dlia-zapysu-v-instagram#client | `../docs/specs/schedule.md:93` | live |
| Guide (064): Schedule: a day with no schedule has no slots and is greyed | porady/zapys-na-manikiur-onlain#steps | `../docs/specs/schedule.md:93` | live |
| Guide (064): Optional guest note on a link booking is shown to the provider | porady/posylannia-dlia-zapysu-v-instagram#you | `../docs/specs/guest-booking.md:52` | live |
| Guide (064): Master link is beautica.app/book/{slug} (transliterated name + suffix), the salon link beautica.app/book/s/{slug} | porady/posylannia-dlia-zapysu-v-instagram#what | `../docs/specs/guest-booking.md:32` | live |
| Guide (064): Independent master gets the master link; salon owner/admin get salon links; salon master gets none | porady/posylannia-dlia-zapysu-v-instagram#what | `../docs/specs/guest-booking.md:33` | live |
| Guide (064): The «Посилання для запису» row lives in own settings (master) or salon settings; copy and share | porady/posylannia-dlia-zapysu-v-instagram#where | `../docs/specs/guest-booking.md:35` | live |
| Guide (064): Copy and share put the bare link on the clipboard / share sheet | porady/posylannia-dlia-zapysu-v-instagram#where | `../docs/specs/guest-booking.md:36` | live |
| Guide (064): Regenerate retires the old link at once; a retired link shows «Посилання на запис більше не активне» | porady/posylannia-dlia-zapysu-v-instagram#where | `../docs/specs/guest-booking.md:39` | live |
| Guide (064): A retired slug answers 410 with the «більше не активне» page | porady/posylannia-dlia-zapysu-v-instagram#where | `../docs/specs/guest-booking.md:41` | live |
| Guide (064): A link of a provider without services or schedule says it does not accept online bookings yet | porady/posylannia-dlia-zapysu-v-instagram#where | `../docs/specs/guest-booking.md:42` | live |
| Guide (064): The link screen shows setup hints (no schedule / no service) | porady/posylannia-dlia-zapysu-v-instagram#where | `../docs/specs/guest-booking.md:43` | live |
| Guide (064): Schedule: weekly template, per-date overrides (custom hours or day off), extra hours; clients see only free time | porady/yak-vesty-zapys-klientiv#schedule | `../docs/specs/schedule.md:30` | live |
| Guide (064): Schedule: weekly template, per-date overrides (custom hours or day off), extra hours; clients see only free time | porady/posylannia-dlia-zapysu-v-instagram#you | `../docs/specs/schedule.md:30` | live |
| Guide (064): A day is working windows minus breaks | porady/yak-vesty-zapys-klientiv#schedule | `../docs/specs/schedule.md:33` | live |
| Guide (064): The master calendar shows a day, 3 days or a week | porady/yak-vesty-zapys-klientiv#journal | `../beautica-mobile/lib/l10n/app_uk.arb:7847` | live |
| Guide (064): A provider can create a walk-in booking by hand | porady/yak-vesty-zapys-klientiv#journal | `../docs/specs/booking.md:22` | live |
| Guide (064): Masters and salons add notes to bookings | porady/yak-vesty-zapys-klientiv#notes | `../docs/specs/booking.md:84` | live |
| Guide (064): The «Клієнти» list shows next visit, visit history and the client's rating from other providers | porady/yak-vesty-zapys-klientiv#notes | `../docs/specs/client.md:61` | live |
| Guide (064): A provider can reschedule or decline a booking, the client is notified | porady/yak-vesty-zapys-klientiv#rules | `../docs/specs/notifications.md:27` | live |
| Guide (064): Booking link works for masters and salons without the client installing the app | porady/yak-vesty-zapys-klientiv#intake | `../docs/specs/guest-booking.md:45` | live |
| Guide (064): Booking link works for masters and salons without the client installing the app | porady/posylannia-dlia-zapysu-v-instagram#what | `../docs/specs/guest-booking.md:45` | live |
| Guide (064): Categories «Перукарські послуги», «Нігтьовий сервіс», «Нарощення вій», «Оформлення брів», «Макіяж» (app names) | porady/yak-zapysatysia-do-maistra-onlain#search | `../beautica-backend/src/main/resources/db/migration/V74__seed_taxonomy_platform_categories.sql:139` | live |
| Guide (064): Categories «Перукарські послуги», «Нігтьовий сервіс», «Нарощення вій», «Оформлення брів», «Макіяж» (app names) | porady/zapys-na-manikiur-onlain#steps | `../beautica-backend/src/main/resources/db/migration/V74__seed_taxonomy_platform_categories.sql:139` | live |
| Guide (064): Categories «Перукарські послуги», «Нігтьовий сервіс», «Нарощення вій», «Оформлення брів», «Макіяж» (app names) | porady/oformlennia-briv-zapys-onlain#steps | `../beautica-backend/src/main/resources/db/migration/V74__seed_taxonomy_platform_categories.sql:139` | live |
| Guide (064): Categories «Перукарські послуги», «Нігтьовий сервіс», «Нарощення вій», «Оформлення брів», «Макіяж» (app names) | porady/naroshchuvannia-viy-zapys-onlain#steps | `../beautica-backend/src/main/resources/db/migration/V74__seed_taxonomy_platform_categories.sql:139` | live |
| Guide (064): Categories «Перукарські послуги», «Нігтьовий сервіс», «Нарощення вій», «Оформлення брів», «Макіяж» (app names) | porady/zapys-do-perukaria-onlain#steps | `../beautica-backend/src/main/resources/db/migration/V74__seed_taxonomy_platform_categories.sql:139` | live |
| Guide (064): Categories «Перукарські послуги», «Нігтьовий сервіс», «Нарощення вій», «Оформлення брів», «Макіяж» (app names) | porady/zapys-do-vizazhysta-onlain#steps | `../beautica-backend/src/main/resources/db/migration/V74__seed_taxonomy_platform_categories.sql:139` | live |
| Guide (064): Category «Нарощення вій» | porady/naroshchuvannia-viy-zapys-onlain#steps | `../beautica-backend/src/main/resources/db/migration/V74__seed_taxonomy_platform_categories.sql:141` | live |
| Guide (064): Brow services in the catalog: correction, tint (dye / henna), lamination | porady/oformlennia-briv-zapys-onlain#kinds | `../beautica-backend/src/main/resources/db/migration/V75__reseed_service_types_taxonomy.sql:137` | live |
| Guide (064): Brow tint with dye and with henna are separate service types | porady/oformlennia-briv-zapys-onlain#kinds | `../beautica-backend/src/main/resources/db/migration/V75__reseed_service_types_taxonomy.sql:138` | live |
| Guide (064): Brow lamination is a service type | porady/oformlennia-briv-zapys-onlain#kinds | `../beautica-backend/src/main/resources/db/migration/V75__reseed_service_types_taxonomy.sql:140` | live |
| Guide (064): Lash services in the catalog: classic, 2D, 3D volume, mega volume | porady/naroshchuvannia-viy-zapys-onlain#effects | `../beautica-backend/src/main/resources/db/migration/V75__reseed_service_types_taxonomy.sql:159` | live |
| Guide (064): Lash extension correction is a separate service type | porady/naroshchuvannia-viy-zapys-onlain#time | `../beautica-backend/src/main/resources/db/migration/V75__reseed_service_types_taxonomy.sql:166` | live |
| Guide (064): Lash extension correction is a separate service type | porady/naroshchuvannia-viy-zapys-onlain#price | `../beautica-backend/src/main/resources/db/migration/V75__reseed_service_types_taxonomy.sql:166` | live |
| Guide (064): Lash extension correction is a separate service type | porady/naroshchuvannia-viy-zapys-onlain#fill | `../beautica-backend/src/main/resources/db/migration/V75__reseed_service_types_taxonomy.sql:166` | live |
| Guide (064): Lash lamination is a separate service type | porady/naroshchuvannia-viy-zapys-onlain#what | `../beautica-backend/src/main/resources/db/migration/V75__reseed_service_types_taxonomy.sql:150` | live |
| Guide (064): Hair services in the catalog: women's, men's and kids' haircuts | porady/zapys-do-perukaria-onlain#services | `../beautica-backend/src/main/resources/db/migration/V75__reseed_service_types_taxonomy.sql:51` | live |
| Guide (064): Hair colouring is a service type | porady/zapys-do-perukaria-onlain#services | `../beautica-backend/src/main/resources/db/migration/V75__reseed_service_types_taxonomy.sql:67` | live |
| Guide (064): Hair lamination / treatment is a service type | porady/zapys-do-perukaria-onlain#services | `../beautica-backend/src/main/resources/db/migration/V75__reseed_service_types_taxonomy.sql:86` | live |
| Guide (064): Makeup services in the catalog: day, evening, bridal | porady/zapys-do-vizazhysta-onlain#kinds | `../beautica-backend/src/main/resources/db/migration/V75__reseed_service_types_taxonomy.sql:173` | live |
| Guide (064): Search lists salons as well as masters | porady/yak-zapysatysia-do-maistra-onlain#faq-text | `../docs/specs/search.md:31` | live |
| Guide (064): A salon has its own booking link / page | porady/yak-zapysatysia-do-maistra-onlain#faq-text | `../docs/specs/guest-booking.md:33` | live |
| Clients page (070): search filters masters by place (city, district), category and price | dlia-kliientiv#h-why | `../docs/specs/search.md:29` | live |
| Clients page (070): search filters by price range and category | dlia-kliientiv#h-why | `../docs/specs/search.md:31` | live |
| Clients page (070): a client adds masters to Favourites («Улюблені») and rebooks them quickly | dlia-kliientiv#h-why | `../docs/specs/favorites.md:16` | live |
| Clients page (070): a wish-list row («Записатись») starts the booking flow on that master and service (FAV-20) | dlia-kliientiv#h-why | `../docs/specs/favorites.md:46` | live |
| Clients page (070): the master profile shows the rating and the number of reviews | dlia-kliientiv#h-anat | `../beautica-mobile/lib/features/master/presentation/widgets/master_reviews_body.dart:160` | live |
| Clients page (070): the master profile shows the number of services per category | dlia-kliientiv#h-anat | `../beautica-mobile/lib/features/master/presentation/widgets/service_category_cards.dart:154` | live |
| Clients page (070): the master profile shows the portfolio («Портфоліо») | dlia-kliientiv#h-anat | `../beautica-mobile/lib/l10n/app_uk.arb:1393` | live |
| Clients page (070): the master profile button is «Записатись до майстра» (leads to the service and time choice) | dlia-kliientiv#h-anat | `../beautica-mobile/lib/l10n/app_uk.arb:4286` | live |
| Clients page (070): the profile button is wired in the public master profile screen | dlia-kliientiv#h-anat | `../beautica-mobile/lib/features/master/presentation/public_master_profile_screen.dart:1040` | live |
| Clients page (070): the profile screen is titled «Профіль майстра» | dlia-kliientiv#h-how | `../beautica-mobile/lib/l10n/app_uk.arb:4257` | live |
| Clients page (070): a client gets a reminder 24 hours and again 2 hours before the visit | dlia-kliientiv#h-how | `../beautica-backend/src/main/java/com/beautica/notification/service/ReminderKind.java:17` | live |
| Clients page (070): the 2 h reminder of the same reminder kinds | dlia-kliientiv#h-how | `../beautica-backend/src/main/java/com/beautica/notification/service/ReminderKind.java:18` | live |
| Clients page (070): booking through a master or salon link needs no app: service, time, name, phone, 6-digit SMS code | dlia-kliientiv#h-link | `../docs/specs/guest-booking.md:45` | live |
| Clients page (070): the link is the master's or the salon's own booking link | dlia-kliientiv#h-link | `../docs/specs/guest-booking.md:32` | live |
| A note is per booking: text up to 2000 characters and up to 2 photos | privacy#data | `../docs/backend-phases/phase-622-client-notes.md:45` | not-live |
| Independent master writes the notes (B622) | privacy#data | `../docs/backend-phases/phase-622-client-notes.md:22` | not-live |
| Salon master and owner-as-master write notes once salon notes ship (B624) | privacy#data | `../docs/backend-phases/phase-624-client-notes-salon.md:14` | not-live |
| Author reads the note | privacy#data | `../docs/backend-phases/phase-624-client-notes-salon.md:20` | not-live |
| In a salon the owner reads the masters' notes | privacy#data | `../docs/backend-phases/phase-624-client-notes-salon.md:21` | not-live |
| In a salon the admin also reads the masters' notes | privacy#data | `../docs/backend-phases/phase-624-client-notes-salon.md:22` | not-live |
| The admin never sees the owner's own notes | privacy#data | `../docs/backend-phases/phase-624-client-notes-salon.md:22` | not-live |
| The client never sees the notes and gets no notification about them | privacy#data | `../docs/backend-phases/phase-622-client-notes.md:228` | not-live |
| Note text is encrypted at rest (CLIENT_NOTE_KEY cipher) | privacy#security | `../docs/backend-phases/phase-622-client-notes.md:50` | not-live |
| Note photos sit in a private bucket behind temporary signed links (15 min) | privacy#security | `../docs/backend-phases/phase-622-client-notes.md:51` | not-live |
| Notes stay in the salon when a master leaves or deletes his own account | privacy#retention | `../docs/backend-phases/phase-624-client-notes-salon.md:29` | not-live |
| Notes are deleted on author delete, client account erase, guest/walk-in anonymisation, and independent-master account deletion | privacy#retention | `../docs/backend-phases/phase-622-client-notes.md:63` | not-live |
| Notes are deleted when the salon is deleted (including the owner's account deletion) | privacy#retention | `../docs/backend-phases/phase-624-client-notes-salon.md:29` | not-live |
| iPhone app links (AASA for /invite/accept* and /bookings/*) are served only after a team id is set in src/data/ios-app.json (empty = no file, 404 as today); paths mirror the Android intent-filter | src:scripts/gen-aasa.mjs#PATHS | `../beautica-mobile/android/app/src/main/AndroidManifest.xml:88` | not-live |
| iPhone app links (AASA) cover the /bookings/ path, as the Android intent-filter does | src:scripts/gen-aasa.mjs#PATHS | `../beautica-mobile/android/app/src/main/AndroidManifest.xml:112` | not-live |
| App Store badge reads «Скоро в App Store» (no link) until an App Store id is set in src/data/ios-app.json, then links to https://apps.apple.com/app/id<id> | src:src/components/DownloadGroup.astro#appStoreUrl | `src/lib/appLinks.ts:20` | not-live |
| Social sign-in (privacy §2): from Google we get the account identifier, name and email (given/family name, name, email, email verified); nothing else is mapped (W082; not-live until prod APP_AUTH_GOOGLE_ENABLED=true) | privacy#data | `../docs/backend-phases/phase-671-social-identity-model.md:148` | not-live |
| Social sign-in (privacy §2): the phone is never taken from the provider; it is confirmed by SMS code as in normal sign-up | privacy#data | `../docs/backend-phases/phase-672-google-sign-in-signup.md:36` | not-live |
| Social sign-in (privacy §2, §5): the provider name pre-fills the sign-up name step (the user edits it) | privacy#data | `../docs/backend-phases/phase-672-google-sign-in-signup.md:83` | not-live |
| Social sign-in (privacy §2): no Google token is kept on the server | privacy#data | `../docs/backend-phases/phase-673-sign-in-methods-settings.md:199` | not-live |
| Social sign-in (privacy §5): the security notice on link and unlink (in-app, email when a confirmed email exists) | privacy#purposes | `../docs/backend-phases/phase-672-google-sign-in-signup.md:330` | not-live |
| Social sign-in (privacy §5): «Вхід і безпека» shows which provider account is linked | privacy#purposes | `../docs/backend-phases/phase-673-sign-in-methods-settings.md:193` | not-live |
| Social sign-in (privacy §5): provider data is not used for advertising (policy commitment, no code behind it) | privacy#purposes | `../docs/website-phases/phase-082-privacy-social-sign-in.md:35` | not-live |
| Social sign-in (privacy §6): Google and Apple act as independent controllers of their sign-in (policy statement, no code behind it) | privacy#recipients | `../docs/website-phases/phase-082-privacy-social-sign-in.md:41` | not-live |
| Social sign-in (privacy §6, §7): nothing is sent to Google; the server only checks the token against Google's public keys (JWKS) | privacy#recipients | `../docs/backend-phases/phase-671-social-identity-model.md:148` | not-live |
| Social sign-in (privacy §6, §7): to Apple the server sends the one-time authorization code (exchanged for a token) | privacy#recipients | `../docs/backend-phases/phase-674-apple-sign-in-disabled.md:46` | not-live |
| Social sign-in (privacy §6): Apple server notifications (access revoked, account deleted) remove the Apple link | privacy#recipients | `../docs/backend-phases/phase-674-apple-sign-in-disabled.md:236` | not-live |
| Social sign-in (privacy §6): Apple relay on/off notifications are received | privacy#recipients | `../docs/backend-phases/phase-674-apple-sign-in-disabled.md:81` | not-live |
| Social sign-in (privacy §8): the Apple token is stored encrypted, only to revoke access at Apple | privacy#retention | `../docs/backend-phases/phase-674-apple-sign-in-disabled.md:48` | not-live |
| Social sign-in (privacy §8): the Apple token is revoked on unlink, on account deletion and when sign-up is not finished | privacy#retention | `../docs/backend-phases/phase-674-apple-sign-in-disabled.md:67` | not-live |
| Social sign-in (privacy §8): unfinished sign-up / link data lives 15 minutes (ticket expiry) | privacy#retention | `../docs/backend-phases/phase-671-social-identity-model.md:94` | not-live |
| Social sign-in (privacy §8): expired tickets are deleted by an hourly job, so unfinished data is gone within two hours | privacy#retention | `../docs/backend-phases/phase-671-social-identity-model.md:144` | not-live |
| Social sign-in (privacy §8): account deletion removes every linked sign-in identity | privacy#retention | `../docs/backend-phases/phase-673-sign-in-methods-settings.md:199` | not-live |
| Social sign-in (privacy §8): the last sign-in method cannot be unlinked (409 LAST_SIGN_IN_METHOD) | privacy#retention | `../docs/backend-phases/phase-673-sign-in-methods-settings.md:194` | not-live |
| Provider email (privacy §2): only a verified Gmail address or an Apple relay address with forwarding on becomes the account email | privacy#data | `../docs/backend-phases/phase-689-google-email-as-notification-email.md:31` | not-live |
| Provider email (privacy §2): no code is needed: the fresh provider sign-in proves the mailbox | privacy#data | `../docs/backend-phases/phase-689-google-email-as-notification-email.md:42` | not-live |
| Provider email (privacy §2): it replaces the user's own email, which is kept in the account | privacy#data | `../docs/backend-phases/phase-689-google-email-as-notification-email.md:74` | not-live |
| Provider email (privacy §2): the own email stops working for sign-in while a provider manages the account email | privacy#data | `../docs/backend-phases/phase-689-google-email-as-notification-email.md:38` | not-live |
| Provider email (privacy §2): the email cannot be changed by hand while a provider manages it | privacy#data | `../docs/backend-phases/phase-689-google-email-as-notification-email.md:25` | not-live |
| Provider email (privacy §2): with both Google and Apple linked, the most recently linked one wins | privacy#data | `../docs/backend-phases/phase-689-google-email-as-notification-email.md:32` | not-live |
| Provider email (privacy §2, §8): after unlink, Apple revoke or delete, or forwarding off: the other provider's address, else the own email unless another account now holds it, else none; editable again | privacy#data | `../docs/backend-phases/phase-689-google-email-as-notification-email.md:162` | not-live |
| Provider email (privacy §2): a switch to another address or a removal is told in the app and by mail to the previous address | privacy#data | `../docs/backend-phases/phase-689-google-email-as-notification-email.md:95` | not-live |
| Provider email (privacy §2): an address held by another Beautica account is not used | privacy#data | `../docs/backend-phases/phase-689-google-email-as-notification-email.md:168` | not-live |
| Provider email (privacy §2): Workspace and custom-domain Google addresses and the Apple ID's real address are never used | privacy#data | `../docs/backend-phases/phase-689-google-email-as-notification-email.md:31` | not-live |
| Provider email (privacy §2): while Apple manages the email, the reset asked by phone and the change-password code go by SMS | privacy#data | `../docs/backend-phases/phase-689-google-email-as-notification-email.md:171` | not-live |
| Provider email (privacy §2): mail to a relay address is sent only from our domain registered with Apple | privacy#data | `../docs/backend-phases/phase-689-google-email-as-notification-email.md:111` | not-live |
| Provider email (privacy §2): the account email is the ATTENDEE of the calendar file attached to registered-client booking mail | privacy#data | `../beautica-backend/src/main/java/com/beautica/notification/ics/BookingIcs.java:88` | live |
| Provider email (privacy §2): our support sees the account email (support form sender, profile report mail) | privacy#data | `../beautica-backend/src/main/java/com/beautica/support/controller/SupportController.java:61` | live |
| Provider email (privacy §6): Apple's relay service forwards relay mail to the real address (policy statement) | privacy#recipients | `../docs/website-phases/phase-083-privacy-provider-email.md:36` | not-live |
| Provider email (privacy §8): the parked own email is kept only to restore it and is deleted with the account | privacy#retention | `../docs/backend-phases/phase-689-google-email-as-notification-email.md:52` | not-live |
| Provider email (privacy §6): Brevo is the email processor (service mail, support and report mail) | privacy#recipients | `../beautica-backend/src/main/resources/application-prod.yml:62` | live |

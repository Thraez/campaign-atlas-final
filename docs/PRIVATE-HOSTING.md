# Private hosting: your steps

After these steps each campaign has its own web address that only its players can open, and nobody
else can read the repository. Until part 9 nothing changes for your present site.

You do the clicks, because they are in your accounts. Everything else is built. Nothing is sent
anywhere until you press "Run workflow" yourself. Do the parts in order, and go on only when the line
**It worked if** is true. You can stop after any part and go on another day, except inside part 9.

Button names were compared with the official pages on 2026-12-25 (list at the end). Nobody has clicked
through it with a real account yet. If a name differs a little, look for the nearest one.

## Time and money

| Part                                | About how long | Can you undo it?      |
| ----------------------------------- | -------------- | --------------------- |
| 1 and 2: Cloudflare and its sign-in | 20 minutes     | yes                   |
| 3 and 4: the key and the addresses  | 20 minutes     | yes                   |
| 5: two empty sites, locked          | 30 minutes     | yes                   |
| 6 to 8: check, send, try            | 45 minutes     | yes                   |
| 9: the switch                       | 45 minutes     | until real lore is in |

These times are estimates. Do parts 1 to 8 some days before you need them.

- **Cloudflare Pages:** free. The limits are 100 sites, 20,000 files a site and 25 MB a file. Your real world was
  45 files, the biggest 2.4 MB, on 2026-12-25. A site over a limit is refused before anything is sent.
- **Cloudflare Zero Trust** (the sign-in): free for up to 50 people. **It asks for payment details also on the
  free plan**, and says it doesn't charge you. Read what you agree to on that page. If you don't want to
  give them, stop there: parts 3 to 9 need it.
- **GitHub:** a private repository on a free account gets $12 of Actions a month, about 2,000 minutes. One
  **send** takes some minutes. Without a payment method on GitHub, runs stop when it is used up, until next
  month. While the repository is public, runs are free.
- An address of your own instead of `pages.dev` costs money. You don't need one.

## The words

- A _project_ is one campaign's site at Cloudflare.
- _Access_ is the sign-in in front of it: a player types their email and gets a code.
- An _application_ is one lock of Access. Each project needs two.
- A _policy_ is the list of who may pass a lock.
- A _campaign id_ is the short name in the campaign's file, such as `main`.

**To run the workflow**, which many steps ask for:

1. On GitHub open the repository, then **Actions**.
2. In the list on the left choose **Send a private site**.
3. Press **Run workflow**. Leave the branch on `main`.
4. Choose the action, type the campaign id, choose the file, and press the green **Run workflow**.
5. Wait for the green tick. Start the next run only after that.

## Before you start

- "Send a private site" is in the list on GitHub under **Actions**.
- Parts 1 to 8 use the invented test world, which has two campaigns, `main` and `sandbox`. So you
  can try everything without risk. Part 9 is for the real world.
- Have two email addresses of your own ready. They play two players in part 8.

## 1. Make a Cloudflare account

_Why: Cloudflare will hold the sites._

1. Go to <https://dash.cloudflare.com/sign-up> and make an account.
2. Confirm the email Cloudflare sends you.
3. Turn on two-factor sign-in in your profile.

**It worked if** you see the Cloudflare dashboard. **To go back:** delete the account.

## 2. Turn on the sign-in by emailed code

_Why: this is what asks a visitor who they are._

1. In the dashboard choose **Zero Trust**.
2. Pick any team name. Players see it in the address of the sign-in page, so don't use a spoiler.
3. Choose the **Free** plan.
4. Finish the payment page.
5. Go to **Integrations > Identity providers**.
6. Press **Add new identity provider** and choose **One-time PIN**.

**It worked if** One-time PIN is in the list. A new account has only Cloudflare's own sign-in there, which
your players can't use. **To go back:** remove One-time PIN from the list.

## 3. Give GitHub the key to Cloudflare

_Why: GitHub builds and checks a site, then sends it. For that it needs a key that can do this and
nothing else._

1. In the Cloudflare dashboard press Ctrl+K, type "Copy account ID" and choose it. Paste it in an empty note
   for a moment. It is 32 letters and digits.
2. Open <https://dash.cloudflare.com/profile/api-tokens> and press **Create Token**.
3. Choose **Custom Token > Get started**. On the newer screen: **Start from scratch**, then **Start with an
   Account policy**, for your account only.
4. Give the key a name, such as "atlas from GitHub".
5. Give it one permission: **Account**, **Cloudflare Pages**, **Edit** (it may say "Read & Write"). Nothing else.
6. If it asks when the key ends, choose one year and put that day in your calendar. After it, sending stops
   until you make a new key. The sites stay up and locked.
7. Press **Continue to summary**, then **Create Token**, and copy the key. Cloudflare shows it once.
8. On GitHub open the repository, then **Settings > Secrets and variables > Actions**.
9. On the **Secrets** tab press **New repository secret**. Name: `CLOUDFLARE_API_TOKEN`. Secret: the key. Press **Add
   secret**.
10. Again **New repository secret**. Name: `CLOUDFLARE_ACCOUNT_ID`. Secret: the id from point 1.
11. On the **Variables** tab press **New repository variable**. Name: `PRIVATE_HOSTING`. Value: `on`.
12. Only if you use secrets **For one character**: also add the secret `ATLAS_CHARACTER_KEYS`. Its value comes from
    the editor: **Player keys**, **Copy for GitHub**. Without it those secrets are left out of the site. Replace it
    after each change of a key, then **send** again.
13. Delete the note from point 1.

Never put the key in a file, a chat or a message.

**It worked if** both names are on the **Secrets** tab and `PRIVATE_HOSTING` is on the **Variables** tab. GitHub never
shows a secret again. **To go back:** delete the variable (the workflow then does nothing), and delete the key
in Cloudflare.

## 4. Choose the addresses

_Why: each campaign needs its own project. If two shared one, one group could open the other's site._

1. Think of a name for `main` and one for `sandbox`. Anyone can guess or see an address, so use a dull name with
   no spoiler. Small letters, digits and hyphens only.
2. Tell Claude: "Put these names in `atlas.sites.json` and merge it", with the two names.

The file then looks like this:

```json
{
  "projects": {
    "main": "blue-door-atlas",
    "sandbox": "red-door-atlas"
  }
}
```

**It worked if** `atlas.sites.json` on GitHub shows your names. **To go back:** change the file, before part 5.

## 5. Make each project and put the sign-in in front

_Why: the first upload is an empty page, so there is something to lock before anything real is there._

Do all of this once for `main`, and then once for `sandbox`.

**The empty site**

1. Run the workflow: action **placeholder**, the campaign id, **atlas.next.config.json**. A new
   Cloudflare account may make only a few projects in its first two days: if the second one is refused, go on after that.
2. Open the finished run and its last step. It says "The empty page is at" and the address. Write the address
   down. If your name was taken, Cloudflare added some letters to it. From here `<address>` means this one.

**The lock on the main address**

3. In Cloudflare go to **Workers & Pages** and open the project.
4. Go to **Settings > General** and press **Enable access policy**. This locks only the extra addresses
   Cloudflare gives each upload. The next points move this lock to the main address.
5. Next to that setting press **Manage**. You are now in Zero Trust, under **Access controls > Applications**.
6. Open the application of this project, and press **Configure** or **Edit**.
7. Under **Public hostname**, delete the `*` in the **Subdomain** field, so that it is empty.
8. Give the application a name of its own, such as "main players".
9. **Session duration:** how long a player stays signed in. Choose one month, the longest.
10. **Login methods:** only One-time PIN.
11. **Policies:** take out the policy that is there and create a new one. Name it after the campaign, such as "main
    players". Action **Allow**, with **Include > Emails**. For now put your first address for `main`, and your second for
    `sandbox`.
12. Save.

Three rules for point 11. Never use the action **Bypass**. Never include **Everyone**. **Never use one policy for two
campaigns:** a change to a policy counts for every application that uses it, so one group would get into the other's site.

**The lock on the extra addresses**

13. Go back to the project's **Settings > General** and press **Enable access policy** again. That makes a second
    application.
14. Open its policy and see that it allows only you. If it is the policy of point 11, make a new one.

**It worked if** Zero Trust lists two applications for the project: one for `<address>` and one for `*.<address>`.
**To go back:** delete the project in **Workers & Pages** and both applications.

## 6. Check that strangers can't get in

_Why: one missed click in part 5 would leave a door open._

1. Run the workflow: action **closed**, `main`, **atlas.next.config.json**.
2. The same for `sandbox`.

**It worked if** both runs are green and the last step says "Closed". If one is red, the last step names the address
that is open. A new address can take a few minutes: wait five, and run it again. Still red? Do part 5 again for that address.

## 7. Send the test world

1. Run the workflow: action **send**, `main`, **atlas.next.config.json**.
2. The same for `sandbox`.

Each run builds, does every safety check, looks again whether strangers can get in, sends, and looks once more.

**It worked if** both runs are green and say "Sent". If a run is red, see [When a run isn't
green](#when-a-run-isnt-green). **To go back:** delete the project.

## 8. Try it as a player

_Why: the workflow can only play a stranger. Only you can play somebody else's player._

Close all private browser windows, and open a new one. This window is your **first** address, a player of `main`.

1. Open the `main` address. You should get a sign-in page. Type your first address, and then the code from the
   email. You should see the map.
2. In the same window open the `sandbox` address. If it asks, sign in with your first address. **You must not get in.**
3. In the same window open the `sandbox` address with each of these behind it. **You must not get in.**
   - `/atlas/atlas.json`
   - `/atlas/search-index.json`
   - `/atlas/assets/maps/ac4c85034fcd1815.png` (a map)

Close that window and open a new private one. This one is your **second** address, a player of `sandbox`.

4. Open the `sandbox` address and sign in with your second address. You should see the map.
5. Open the `sandbox` address with the map from point 3 behind it. You should see the picture. (This shows that point
   3 tried a file that is really there.)
6. Open the `main` address. **You must not get in.**
7. Open the `main` address with `/atlas/assets/audio/f2e2c80d.ogg` (a sound) behind it. **You must not get in.** The test
   world has a sound only in `main`.

Then on a phone, with your first address:

8. Open the `main` address, sign in and look at the map.
9. Choose "Add to Home Screen" and open the atlas from there. It may ask you to sign in once more.
10. Turn on flight mode and open it again. What you looked at before should still be there.

**All good?** Tell Claude the result for H-02 and go on. **You got in where you must not?** Stop, and correct
the policies in part 5, points 11 and 14.

## 9. The switch

_Why: from here on real content may come in. So first the old open site and the open repository close._

Take an hour in which nobody else changes the atlas. **It is a one-way door once real content is in.** Until then
you can undo every point.

**First the new site, while the old one still works**

1. Tell Claude: "Do H-03 now". Claude looks whether the repository holds only test content, its history included.
2. In Zero Trust, open the policy of `main` and replace your test address by the players' addresses and your own.
3. Run the workflow: action **closed**, `main`, **atlas.config.json**.
4. Run the workflow: action **send**, `main`, **atlas.config.json**. It replaces the test world at that address.
5. Open the address in a private window and sign in. You should see the real world.

**Then close the old one**

6. **Actions > Publish Atlas**, the three dots, **Disable workflow**.
7. Look at the list of runs there. If one is still going (a yellow dot), wait until it is done. Turning the workflow off
   doesn't stop it, and it would put the old site back.
8. **Settings > Pages**, the three dots next to "Your site is live at", **Unpublish site**.
9. Wait ten minutes: GitHub lets browsers keep a page that long. Then open the old `github.io` address in a new
   private window. It should say 404.
10. **Settings > General**, at the bottom under **Danger Zone**: **Change visibility**, and choose private.
11. Read what GitHub says, and confirm it.
12. Open the repository's address in a private window. It should say 404.
13. Tell Claude: "Do H-04 now". Claude checks that the repository is private, and then changes `hosting` to `private` in a
    pull request. From that moment Sync from Obsidian may write. **Don't put real lore in before this is merged.**
14. Send your players the new address, with the text under [What a player sees](#what-a-player-sees).

**It worked if** all three are true in a private window: the repository says 404, the old `github.io` address says 404,
and the new address asks for an email.

**To go back**, only while no real content was ever saved to the repository: set `hosting` to `public`, make the
repository public, enable **Publish Atlas** and run it. **Once real content is in, never make the repository public
again.** Old versions stay in its history, also after you delete the files.

**What stays readable of the old, open time.** Only what was public before:

- Copies (forks) others made stay public. There were none on 2026-12-25. Copies downloaded to a computer can't
  be seen or called back.
- Search engines and web archives may show old pages for a while.
- A player who put the old atlas on their home screen keeps the old version there. It never changes again. Ask them
  to delete it.
- The packed sites GitHub made for each publish are deleted after a day. The history and the logs are private with the
  repository.

That is why no real secret may be in the repository before point 13.

## 10. Afterwards

- **Publish a change:** merge it, then run the workflow with **send** and **atlas.config.json**. Merging alone no
  longer changes what players see.
- **A new player:** add their email to the campaign's policy and send them the address.
- **A player leaves:** remove their email from the policy. Then open the application and choose **Revoke
  existing tokens**, or they stay in until their month ends. The others sign in again. What their
  device already stored stays there.
- **A new campaign:** parts 4, 5 and 6, then **send**.
- **You changed a player key** (a secret for one character): give the keys to GitHub again
  ([DM_GUIDE.md](DM_GUIDE.md#keep-a-secret-for-one-character)), then **send**. Where the guide or the editor says
  **Publish Atlas**, that is **Send a private site** from now on.
- **You sent something wrong:** close the site to players first. Take every email except your own out of its policy (a policy can't be
  empty) and save. Then open the application and choose **Revoke existing tokens**. Until you revoke, players who are signed in can still open it. What a device already stored stays there. If revoking doesn't work, delete the project
  in Cloudflare. Then fix the mistake, **send** again, and put the players' emails back. Cloudflare keeps earlier uploads for a time at
  addresses of their own; only you can open those (part 5, point 14). To remove one, use the project's
  **Deployments** list.
- **The new version is broken, but holds no secret:** in Cloudflare open the project, **Deployments**, the three dots at
  the version before, **Rollback to this deployment**
  ([how](https://developers.cloudflare.com/pages/configuration/rollbacks/)). Never choose one from before part 9: that is the
  test world.
- **A campaign you deleted, or a test site you no longer need** (`sandbox`, after part 9): deleting it in the editor
  doesn't take its site offline. Delete its project in Cloudflare, its two applications and its line in
  `atlas.sites.json`.
- **You lost the key, it ended, or somebody saw it:** delete it in Cloudflare, make a new one (part 3), and replace the
  secret on GitHub.

## What a player sees

1. They open the address and see a page of Cloudflare that asks for their email, not a page of the atlas.
2. They type it and press **Send login code**. The email comes from `noreply@notify.cloudflare.com`. A code works once, for 10
   minutes.
3. They type the code and are in, for as long as the session duration.

Somebody who is not on the list still reads "A code has been emailed to you", but gets no email. So when a player says
"no email comes": look in their spam folder, then whether the address in the policy is exactly the one they typed.

**The atlas on the home screen, and without a network.** They open the new address, sign in, and add that one to the
home screen. On an iPhone the app may ask them to sign in once more. Without a network it shows what the
device stored. When their session has ended, it asks for the sign-in as soon as there is a network; without one it goes on
showing the stored copy.

A text you can send:

> The atlas has a new address: (address). Type your email there and you get a code. No email? Look in spam, or
> tell me which address you used. If the old atlas is on your home screen, delete it and add the new one.

## When a run isn't green

Open the run, then the step with the red cross, and read its last lines. If you don't understand them, give them to
Claude. They never hold the key.

| What you see                                                         | What it means and what to do                                                                                                     |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| The run is grey, "skipped"                                           | `PRIVATE_HOSTING` isn't `on` (part 3, point 11), or you chose another branch than `main`.                                        |
| "THE SITE WAS SENT AND STRANGERS MAY BE ABLE TO OPEN IT"             | **Delete the project in Cloudflare first**, and look for the reason later. Then parts 5 and 6 again.                             |
| "The site was sent, but its sign-in could not be checked"            | The new address doesn't answer yet. Run **closed** in a few minutes. If that is red too, do as in the line above.                |
| "Nothing was sent, because strangers could open the site"            | The address it names has no lock. Part 5 for that address.                                                                       |
| Red in "Build and scan"                                              | Nothing was sent. A check found something in the content, and says what. Players still have the version before.                  |
| "the upload failed", or "Cloudflare doesn't list it"                 | Players still have the version before, or already the new one. Run **closed** to be sure that it is locked, then **send** again. |
| "already holds an upload"                                            | **placeholder** worked the first time. Go on with part 5, point 3.                                                               |
| "Cloudflare answered 401" or "403"                                   | The key or the account id is wrong, or the key ended. Part 3.                                                                    |
| "names no project for the campaign"                                  | The campaign id is typed wrong, or part 4 isn't merged.                                                                          |
| `atlas.config.json has "hosting": "private" but this repo is public` | Part 9, points 10 and 11.                                                                                                        |
| Runs don't start and GitHub speaks of billing                        | This month's free Actions are used up. The sites stay up. Wait for the next month.                                               |

## Where the facts come from (read 2026-12-25)

- Pages: [limits](https://developers.cloudflare.com/pages/platform/limits/),
  [sign-in on pages.dev](https://developers.cloudflare.com/pages/platform/known-issues/),
  [the extra addresses](https://developers.cloudflare.com/pages/configuration/preview-deployments/),
  [upload from GitHub](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/)
- The key: [create a token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) (the newer screen; the page above
  still describes the older one),
  [account id](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/)
- Zero Trust: [plans](https://www.cloudflare.com/plans/sase-zero-trust.md),
  [first setup](https://developers.cloudflare.com/cloudflare-one/setup/),
  [One-time PIN](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/),
  [sessions](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/),
  [policies](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/policy-management/)
- GitHub: [visibility](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility),
  [plans](https://docs.github.com/en/get-started/learning-about-github/githubs-plans),
  [Actions costs](https://docs.github.com/en/billing/concepts/product-billing/github-actions),
  [turn off a workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/disable-and-enable-workflows),
  [unpublish a site](https://docs.github.com/en/pages/getting-started-with-github-pages/unpublishing-a-github-pages-site)

Not checked by anyone yet: the clicks themselves, the first real upload, and the home-screen app behind the sign-in on a
real phone, since those take your account. Parts 5 to 8 are that test, with invented content.

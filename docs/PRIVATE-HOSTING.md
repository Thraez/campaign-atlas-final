# Private hosting: your steps

After these steps each campaign has its own web address that only its players can open, and nobody
else can read the repository. Until step 9 nothing changes for your present site.

You do the clicks, because they are in your accounts. Everything else is built. Nothing is sent
anywhere until you press "Run workflow" yourself.

Facts marked "read 2026-12-23" come from the official pages listed at the end. Buttons move around:
if a name differs a little, look for the nearest one.

**What it costs.** Cloudflare Pages is free for a site this size, and Cloudflare Zero Trust, which
does the sign-in, is free for up to 50 people (read 2026-12-23). Zero Trust asks for payment details
also on the free plan, and says it doesn't charge you. If you don't want to give them, stop at step 1.
GitHub gives a free account $12 of Actions a month for private repositories, about 2,000 minutes of
the kind used here. When it is used up, runs stop until next month, unless you added a way to pay.

**The words.** A _project_ is one campaign's site at Cloudflare. _Access_ is the sign-in in front of
it: a player types their email and gets a code. A _campaign id_ is the short name in the campaign's
file, such as `main`.

## Before you start

- This work is merged into `main`, so "Send a private site" is listed on GitHub under **Actions**.
- Steps 1 to 8 use the invented test world, which has two campaigns, `main` and `sandbox`. So you
  can try everything without risk. Steps 9 and 10 are for the real world.
- Have two email addresses of your own ready. They play two players in step 8.

## 1. Make a Cloudflare account

_Why: Cloudflare will hold the sites._

1. Go to <https://dash.cloudflare.com/sign-up> and make an account. Turn on two-factor sign-in.
2. Confirm the email Cloudflare sends you.

**It worked if** you see the Cloudflare dashboard. **To go back:** delete the account.

## 2. Turn on the sign-in by emailed code

_Why: this is what asks a visitor who they are._

1. In the dashboard choose **Zero Trust**. Pick any team name. Players see it in the address of the
   sign-in page, so don't use a spoiler.
2. Choose the **Free** plan and finish the payment page.
3. Go to **Integrations > Identity providers > Add new identity provider > One-time PIN**.

**It worked if** One-time PIN is in the list. It is not there by itself. **To go back:** remove it from
the list.

## 3. Give GitHub the key to Cloudflare

_Why: GitHub builds and checks a site, then sends it. For that it needs a key that can do this and
nothing else._

1. Your account id: open the Cloudflare dashboard. It is the 32 letters and digits in the address
   bar, right after `dash.cloudflare.com/`.
2. The key: in Cloudflare open your profile, then **API Tokens > Create Token > Create Custom Token**.
   Give it one permission: **Account**, **Cloudflare Pages**, **Edit**. Limit it to your account. Create it
   and copy it. Cloudflare shows it once.
3. On GitHub open the repository, then **Settings > Secrets and variables > Actions**.
4. On the **Secrets** tab, under repository secrets, add these two:

   | Name                    | Value                |
   | ----------------------- | -------------------- |
   | `CLOUDFLARE_ACCOUNT_ID` | the id from point 1  |
   | `CLOUDFLARE_API_TOKEN`  | the key from point 2 |

5. On the **Variables** tab add `PRIVATE_HOSTING` with the value `on`.
6. Only if you use secrets **For one character**: on the **Secrets** tab also add `ATLAS_CHARACTER_KEYS`. Its
   value comes from the editor: **Player keys**, **Copy for GitHub**. Without it those secrets are left out of
   the site. Replace it after each change of a key, then **send** again.

Never put the key in a file, a chat or a message.

**It worked if** the names are in the list of secrets. GitHub never shows their values again.
**To go back:** delete the variable (the workflow then does nothing), and delete the key in Cloudflare.

## 4. Choose the addresses

_Why: each campaign needs its own project. If two shared one, one group could open the other's site._

1. Think of a name per campaign. The address becomes `https://<name>.pages.dev`. Anyone can guess or see
   an address, so use a dull name with no spoiler. Small letters, digits and hyphens only.
2. On GitHub open `atlas.sites.json`, press the pencil and fill in the names, for example:

   ```json
   {
     "projects": {
       "main": "blue-door-atlas",
       "sandbox": "red-door-atlas"
     }
   }
   ```

3. Save it through a pull request and merge that. Or ask Claude to do this step with your names.

**It worked if** the file on `main` shows your names. **To go back:** change the file.

## 5. Make each project and put the sign-in in front

_Why: the first upload is an empty page, so there is something to lock before anything real is there._

Do all of this once for `main` and once for `sandbox`.

1. On GitHub: **Actions > Send a private site > Run workflow**. Choose action **placeholder**, the
   campaign id, and **atlas.next.config.json**. Wait for the green tick.
2. In Cloudflare: **Workers & Pages**, open the project, **Settings > General > Enable access policy**.
   This locks only the extra addresses Cloudflare gives each upload. The main address comes next.
3. Next to that setting choose **Manage**. You are now in Zero Trust, under **Access controls >
   Applications**. Open the application that was just made and edit it:
   - Under **Public hostname**, delete the `*` from the **Subdomain** field, so it is empty.
   - Give the application a name of its own, such as "main players".
   - **Session duration:** how long a player stays signed in. The usual is 24 hours. Choose the longest you like.
   - **Login methods:** only One-time PIN.
   - **Policies:** one policy, action **Allow**, with **Include > Emails** and the players' addresses.
     For now put your first address for `main`, your second for `sandbox`. Take out any other
     policy or rule. Never use the action **Bypass**, and never include **Everyone**.
   - Save.
4. Go back to the project's **Settings > General** and press **Enable access policy** again. That
   makes a second application, for the extra addresses. Let its policy allow only you.

**It worked if** Zero Trust lists two applications for the project: one for `<name>.pages.dev` and one for
`*.<name>.pages.dev`. **To go back:** delete the project in **Workers & Pages** and both applications.

## 6. Check that strangers can't get in

_Why: one missed click in step 5 would leave a door open._

**Run workflow** with action **closed**, for `main` and then for `sandbox`.

**It worked if** the run is green and its last step says "Closed". If it is red, the last step names the address that is
open. Do step 5 again for that address. A brand new address can take a few minutes to work.

## 7. Send the test world

**Run workflow** with action **send** and **atlas.next.config.json**, for both campaigns. It builds,
runs every safety check, looks again whether strangers can get in, sends, and looks once more.

**It worked if** the run is green and says "Sent". If it says "THE SITE WAS SENT AND STRANGERS MAY BE
ABLE TO OPEN IT", delete the project in Cloudflare first and ask questions later.
**To go back:** delete the project, or do step 5 again.

## 8. Try it as a player

_Why: the workflow can only play a stranger. Only you can play somebody else's player._

Use a private browser window for each line. A code is valid for 10 minutes.

| You are                         | You open                                                                    | You should see                      |
| ------------------------------- | --------------------------------------------------------------------------- | ----------------------------------- |
| your first address              | the `main` site                                                             | a code by email, then the map       |
| your first address, same window | the `sandbox` site                                                          | no way in                           |
| your first address, same window | `/atlas/atlas.json` and `/atlas/search-index.json` on the `sandbox` address | no way in, and no text of the atlas |
| your first address, same window | a picture and a sound file on the `sandbox` address                         | no way in                           |
| your second address             | the `sandbox` site, then the `main` site                                    | in, then no way in                  |

For the picture and the sound: open the `sandbox` site as your second address, copy the address of
a picture (right click), and for a sound any address in the browser's network list that ends in
`.ogg`. Then open them as your first address.

Somebody who is not on the list still reads "A code has been emailed to you", but gets no email.

Also try once on a phone: the map, a sound, "Add to Home Screen", and the site with the network off.

**All good?** Go on. **One wrong line?** Stop, and fix the policy in step 5.

## 9. The switch

_Why: from here on real content may come in. So first the old open site and the open repository close._

**This is a one-way door once real content is in.** Until then you can undo every point.

1. **Actions > Publish Atlas**, the menu with three dots, **Disable workflow**.
2. **Settings > Pages**, the three dots next to "Your site is live at", **Unpublish site**.
3. **Settings > General**, at the bottom **Change visibility > Make private**. GitHub says what
   goes with it: stars and watchers are lost, and copies (forks) others made stay public. Whatever was public
   until now may have been copied. That is why it holds only test content.
4. Tell Claude: "Do H-04 now". Claude then changes `hosting` to `private` in `atlas.config.json` in a pull
   request. From that moment Sync from Obsidian may write.
5. For the real world: put the players' addresses in the policy of step 5, and run **closed**, then **send**,
   with **atlas.config.json**.

**It worked if** all three are true in a private window: the repository page says 404, the old
`github.io` address says 404, and the new address asks for an email.

**To go back**, only while no real content was ever saved to the repository: set `hosting` to `public`,
make the repository public, enable the workflow and run it. **Once real content is in, never make the
repository public again.** Old versions stay in its history, also after you delete the files.

## 10. Afterwards

- **Publish a change:** merge it, then **Run workflow** with **send**. Merging alone no longer
  changes what players see.
- **A new player:** add their email to the campaign's policy and send them the address.
- **A player leaves:** remove their email from the policy. Then open the application and choose **Revoke
  existing tokens**, or they stay in until their session ends; the others sign in again. What their
  device already stored stays there.
- **A new campaign:** steps 4, 5, 6, then **send**.
- **You sent something wrong:** the quickest way to close a site is to delete all emails from its policy
  and revoke the tokens. Then fix it and **send** again. Cloudflare keeps earlier uploads at addresses of
  their own; only you can open those (step 5, point 4). To remove one, use the project's
  **Deployments** list.
- **A campaign you deleted, or a test site you no longer need:** deleting it in the editor doesn't take
  its site offline. Delete its project in Cloudflare, its two applications and its line in
  `atlas.sites.json`.
- **You lost the key or somebody saw it:** delete it in Cloudflare, make a new one, replace the secret.

## Where the facts come from (read 2026-12-23)

- Pages: [limits](https://developers.cloudflare.com/pages/platform/limits/),
  [sign-in on pages.dev](https://developers.cloudflare.com/pages/platform/known-issues/),
  [upload from GitHub](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/)
- Zero Trust: [plans](https://www.cloudflare.com/plans/sase-zero-trust.md),
  [first setup](https://developers.cloudflare.com/cloudflare-one/setup/),
  [One-time PIN](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/),
  [sessions](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/)
- GitHub: [visibility](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility),
  [Actions costs](https://docs.github.com/en/billing/concepts/product-billing/github-actions),
  [unpublish a site](https://docs.github.com/en/pages/getting-started-with-github-pages/unpublishing-a-github-pages-site)

Not checked by anyone yet: the clicks themselves, since that takes your account.

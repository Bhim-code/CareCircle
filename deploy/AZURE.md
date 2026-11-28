# Hosting CareCircle on Microsoft Azure (one Linux server)

Everything runs on one small Linux virtual machine with Docker:

| Container | What it is |
|---|---|
| `db` | PostgreSQL 16 (data on a Docker volume) |
| `api` | The FastAPI backend; brings the database up to date when it starts |
| `jobs` | The background jobs: reminders, missed-dose and missed-task alerts |
| `caddy` | HTTPS (a free certificate, renewed by itself), the admin panel at `/`, the API at `/api` |

One address serves it all, for example `https://carecircle-demo.canadacentral.cloudapp.azure.com`:
the admin panel at `/`, the API at `/api`. The mobile app uses `https://<address>/api`.

Time: about 1 to 2 hours the first time. Cost: a B1s machine is in Azure for Students'
free services (750 hours a month for 12 months); a bigger B2s is roughly $30 a month,
well inside the $100 student credit.

This is for a demo or pilot with test data. Before real clients' health information
goes on it, read "Health information" in `backend/docs/DEPLOY.md`.

---

## 1. Create the virtual machine (Azure portal, about 10 minutes of clicks)

1. Open <https://portal.azure.com>, search for **Virtual machines**, then **Create** →
   **Azure virtual machine**.
2. **Basics** tab:
   - Subscription: **Azure for Students**
   - Resource group: **Create new** → `carecircle-rg` (deleting this group later deletes everything)
   - Virtual machine name: `carecircle-vm`
   - Region: **(Canada) Canada Central**
   - Availability options: **No infrastructure redundancy required**
   - Security type: **Standard**
   - Image: **Ubuntu Server 24.04 LTS - x64 Gen2**
   - Size: **Standard_B1s** (free services; 1 GB memory). If it is too slow, resize it to
     **Standard_B2s** later (step 9).
   - Authentication type: **SSH public key**, username `azureuser`,
     SSH public key source **Generate new key pair**, key pair name `carecircle-key`
   - Public inbound ports: **Allow selected ports**, and tick **SSH (22)**, **HTTP (80)**, **HTTPS (443)**
3. **Disks** tab: OS disk type **Standard SSD**. Leave the rest.
4. **Review + create** → **Create** → **Download private key and create resource**. Keep
   the downloaded `carecircle-key.pem` safe: it is the only way in.
5. When it says the deployment is complete, click **Go to resource**.
6. Give it a name on the internet: on the machine's **Overview**, next to **DNS name**, click
   **Not configured**. In **DNS name label** type a name such as `carecircle-demo`, then
   **Save**. Your address is now `carecircle-demo.canadacentral.cloudapp.azure.com`
   (shown on the Overview).

## 2. Connect from Windows

Open **Command Prompt** and move the key into your `.ssh` folder, so only you can read it
(Windows' ssh refuses a key that others can read):

```
mkdir %USERPROFILE%\.ssh
move %USERPROFILE%\Downloads\carecircle-key.pem %USERPROFILE%\.ssh\
icacls %USERPROFILE%\.ssh\carecircle-key.pem /inheritance:r
icacls %USERPROFILE%\.ssh\carecircle-key.pem /grant:r "%USERNAME%:R"
ssh -i %USERPROFILE%\.ssh\carecircle-key.pem azureuser@carecircle-demo.canadacentral.cloudapp.azure.com
```

Answer `yes` the first time. The prompt changes to `azureuser@carecircle-vm:~$`: you are on
the server. Everything below runs there, one line at a time.

## 3. Prepare the server

Add 2 GB of swap (spare memory on disk; a B1s machine has only 1 GB):

```
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

Install Docker, and let your user run it:

```
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker azureuser
exit
```

Connect again (the same `ssh` line as in step 2), then check: `docker version` shows a
Server section.

## 4. Download CareCircle

The repository is private, so make a read-only token on GitHub first: **Settings** →
**Developer settings** → **Personal access tokens** → **Fine-grained tokens** →
**Generate new token**. Repository access: **Only select repositories** → `Bhim-code/CareCircle`.
Permissions: **Contents: Read-only**. Expiration: 30 days. Copy the token.

```
git clone https://github.com/Bhim-code/CareCircle.git carecircle
```

When it asks: Username = your GitHub name, Password = **the token** (pasting shows nothing;
press Enter).

## 5. Fill in the settings

```
cd ~/carecircle/deploy
cp .env.example .env
openssl rand -hex 24
openssl rand -hex 48
nano .env
```

The two `openssl` lines print random values: use the first for `POSTGRES_PASSWORD` and the
second for `JWT_SECRET`. In `nano`, replace every `<...>`:
- `<your-name>` with your DNS name label (for example `carecircle-demo`), in all five places
- `<gmail-app-password>` with the Gmail App Password (the 16 letters, no spaces)

Save with **Ctrl+O**, Enter, and leave with **Ctrl+X**. `.env` stays on the server only;
it is never committed.

## 6. Start it

```
docker compose up -d --build
docker compose ps
```

The first build takes 5 to 10 minutes. `ps` should show `db`, `api`, `jobs` and `caddy` as
running (`db` also as healthy). Watch the API start:

```
docker compose logs -f api
```

Wait for `Application startup complete`, then **Ctrl+C** (the API keeps running).

Open `https://carecircle-demo.canadacentral.cloudapp.azure.com` in your browser. The first
visit can take a minute while Caddy gets the HTTPS certificate.

## 7. Accounts: demo data or real ones

**For a demo** (the demo companies, people and five weeks of records; password `demo1234`):

```
docker compose exec -e ENVIRONMENT=development api python -m app.seed
```

Sign in as `sue@demo.carecircle.test` (supervisor), `mia@demo.carecircle.test` (manager)
or `al@demo.carecircle.test` (platform owner). Before showing the demo on another day:

```
docker compose exec -e ENVIRONMENT=development api python -m app.seed_more_demo
```

**For real use**, create the platform owner (it asks for a password) and add companies and
people from the admin panel:

```
docker compose exec api python -m app.cli create-staff --role admin --email you@example.com --name "Your Name"
```

Never load the demo into a server that real people use.

## 8. Daily backups

```
mkdir -p ~/backups
chmod +x ~/carecircle/deploy/backup.sh
~/carecircle/deploy/backup.sh
(crontab -l 2>/dev/null; echo "15 3 * * * $HOME/carecircle/deploy/backup.sh >> $HOME/backups/backup.log 2>&1") | crontab -
```

The first line makes the folder, the third runs a backup now (it prints `backup done`), and
the last runs it every night at 03:15 server time, keeping 14 days. To copy the newest
backup to your PC, run this **on Windows** (not on the server):

```
scp -i %USERPROFILE%\.ssh\carecircle-key.pem "azureuser@carecircle-demo.canadacentral.cloudapp.azure.com:backups/*" %USERPROFILE%\Downloads\
```

## 9. Everyday tasks

| Task | Command (on the server, in `~/carecircle/deploy`) |
|---|---|
| Update to the newest code on GitHub | `git pull && docker compose up -d --build` |
| See what is running | `docker compose ps` |
| Read the API's log | `docker compose logs --tail 100 api` |
| Read the jobs' log | `docker compose logs --tail 100 jobs` |
| Restart everything | `docker compose restart` |
| Stop everything (data stays) | `docker compose down` |

Making it faster: in the portal, the VM → **Size** → **Standard_B2s** → **Resize** (it
restarts; nothing is lost).

## 10. The mobile app

In the app's `.env` on your PC set:

```
EXPO_PUBLIC_API_URL=https://carecircle-demo.canadacentral.cloudapp.azure.com/api
```

and restart Expo with `npx expo start -c`. Phones can now use it from anywhere.

## 11. When the month is over

In the portal: **Resource groups** → `carecircle-rg` → **Delete resource group**, type its
name, **Delete**. The machine, its disk, its address and all the data are gone, and nothing
more is charged. Take a last backup first (step 8) if you want to keep the data.

## If something goes wrong

- **The site does not open:** check the VM is running (portal → Overview → Status), then
  `docker compose ps` on the server. If `caddy` keeps restarting, read
  `docker compose logs caddy`: the usual cause is a wrong `SITE_ADDRESS` in `.env`, or
  ports 80 and 443 not open (portal → VM → **Networking** → add inbound rules for 80 and 443).
- **"Cannot reach the API"** in the admin panel: `docker compose logs --tail 50 api`.
- **Emails are not sent:** check the four `SMTP_` lines in `.env`, then
  `docker compose up -d` to apply them. The admin panel's Email page sends a test.
- **The build stops with "Killed":** the machine ran out of memory. Check the swap
  (`free -h` should show 2 GB of swap), or resize to B2s.

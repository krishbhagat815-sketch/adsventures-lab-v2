# AdsVentures Lab V2 — Agency Management System

Built with the exact requested stack inside an isolated subfolder (`adsventures-lab-v2/`), keeping TradeX Academy files and live Firebase `parth-hog-fe9ad` completely untouched.

## Tech Stack
- **Frontend:** React 18 + TypeScript (TSX) + Vite + Tailwind CSS + Recharts
- **Backend:** Node.js + Express + TypeScript (works on Firebase Spark or Blaze)
- **Database / Auth / Storage / Hosting:** Firebase Firestore, Firebase Auth, Firebase Storage, Firebase Hosting

## Quick Start (Safe Local Demo Mode — No Firebase Keys Needed)

1. Install dependencies:
   ```powershell
   npm --prefix backend install
   npm --prefix frontend install
   ```
2. Start backend (`http://localhost:4000`):
   ```powershell
   npm --prefix backend run dev
   ```
3. In a second terminal, start frontend (`http://localhost:5173`):
   ```powershell
   npm --prefix frontend run dev
   ```
4. Use the **Demo Mode — Switch Role** dropdown in the top bar to test all 13 roles (`admin`, `sr_dmm`, `jr_dmm`, `sr_pm`, `jr_pm`, `sr_gd`, `jr_gd`, `sr_ve`, `jr_ve`, `sr_vg`, `jr_vg`, `hr_manager`, `client`).

## Verify Build & RBAC / Workflow Tests
```powershell
npm --prefix backend run typecheck
npm --prefix backend test
npm --prefix backend run build
npm --prefix frontend run typecheck
npm --prefix frontend run build
```

## Connecting a New Firebase Project (Production)
1. Create a brand-new Firebase project (do **not** reuse `parth-hog-fe9ad`).
2. Copy `backend/.env.example` → `backend/.env` and set `DEMO_MODE=false` + Firebase Admin credentials (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` or `GOOGLE_APPLICATION_CREDENTIALS`).
3. Copy `frontend/.env.example` → `frontend/.env` and set `VITE_DEMO_MODE=false` + your new Firebase web config keys.
4. Deploy rules and hosting:
   ```powershell
   npx firebase-tools deploy --only firestore:rules,storage:rules,hosting
   ```

## Core Architecture Enforced
- **13 Roles & Strict Hierarchy (Diagrams 1–4):** Admin has full operational access; every Senior role (`sr_dmm`, `sr_pm`, `sr_gd`, `sr_ve`, `sr_vg`) manages their paired Junior; Sr. PM assigns across all non-HR departments; Jr. PM production assignment is conditionally toggled by Sr. PM.
- **8-Level Manager-Controlled Access (Diagram 3):** Hard ceiling check ensures no Senior can grant a permission level higher than their own.
- **15-Stage Content Workflow (Diagram 5):** Raw footage routes to **Sr. PM** → Sr. VE / Sr. GD; Client **NO** routes to **Sr. PM**; Client **YES** routes to **Sr. PM → Sr. DMM → Jr. DMM**; **Publish** is hard-locked until all 4 approval/handoff gates are true.
- **Isolated HR Firewall (Diagram 6):** All non-HR roles (including Sr. PM) receive HTTP `403` on `/api/hr/overview` and cannot view or assign HR tasks.

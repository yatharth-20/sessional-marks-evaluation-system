# Student Sessional Marks Evaluation System

A client-side, serverless web application for automating student sessional marks evaluation, dynamic grade thresholding, bonus optimization, CSV bulk sanitization, and real-time visual analytics. Built with **HTML5**, **CSS3 (Glassmorphism Design System)**, **Vanilla JavaScript**, **Chart.js**, and **structured LocalStorage hashing**.

> **Course**: Design and Analysis of Algorithms (`TCS 409`) · **Team**: NextGen Pioneers (`DAA-IV-T224`)

---

## Key Architecture & Features

- **Glassmorphism Responsive UI (`styles.css`)**: Frosted-glass panels (`backdrop-filter: blur(...)`), luminous borders, high-contrast typography, grade/role badges, and responsive layouts adapting to desktop, tablet (`<= 900px`), and mobile (`<= 600px`) screens.
- **Role-Based Access Control (`js/auth.js`, `login.html`, `select-role.html`)**: Signed client-side session authentication with role-enforced access control (`Student`, `Teacher`, `Admin`) and fine-grained action permissions.
- **Structured Hashing in LocalStorage (`js/storage.js`)**: O(1) hash-indexed student store with canonical JSON FNV-1a integrity hashing verified across browser refreshes, tamper detection/repair, legacy `marksData` migration, and verified JSON backup/restore.
- **Dynamic Grade Thresholding & Automated Grade Predictor (`js/evaluator.js`)**: Sequential comparison algorithm calculating exact gaps to the next grade threshold, awarding up to `5` upgrade bonus marks for eligible passing students, and providing live what-if predictions.
- **CSV Bulk Import & Data Sanitization Layer (`js/csv.js`)**: Parses RFC-4180 CSV files, strips UTF-8 BOM/`%`/unsafe characters, resolves inconsistent header aliases (e.g., `Roll No`, `Attendance (%)`, `Assignments`, `Marks`), clamps out-of-range values, merges duplicate IDs, and maps rows to a standardized JSON schema.
- **Full Student Records CRUD (`dashboard.html`, `js/dashboard.js`)**: Create, Read, Search/Filter, Update, and Delete student evaluation records and subject marks.
- **Visual Analytics (`js/analytics.js`)**: Interactive **Chart.js** charts (Grade Distribution, Before vs. After Upgrade Bonus Comparison, and Attendance vs. Final Total Performance Trend) with an automatic native Canvas fallback when offline.
- **Result Notifications — Mail-Merge**: Personalized student result notice templates with live preview, `mailto:` draft launch, clipboard copy, and `result_notifications_mailmerge.csv` export.

---

## Features by Role

### 1. Student (`student` / `student123`, or any Student ID like `S101` or `230211178` with `student123`)
- **My Sessional Marks & Grade Breakdown**: Automatically loads the signed-in student's record (or look up by Student ID/Name) with visual progress meters for Attendance (`/10`), Assignments (`/10`), Upgrade Bonus (`/5`), Total Sessional (`/25`), Final Score (`/100`), Grade Predictor notes, and individual subject marks.

### 2. Teacher (`teacher` / `teacher123`)
- **Sessional Marks Calculator & Automated Grade Predictor**: Live preview as you enter Attendance (`0–100%`), Assignments (`0–5`), and Current Marks (`0–75`), displaying exact sequential gap-to-next-grade analysis and saving evaluated records.
- **Submit & Delete Subject Marks**: Record, inspect, or delete subject marks (`0–100`).
- **Search, Filter & Export Processed Grades**: Filter by Student ID/Name, Grade (`10`–`F`), or Bonus Upgraded status, and export `student_grades_processed.csv`.
- **Visual Analytics**: View institutional KPIs and Chart.js performance trends.

### 3. Admin (`admin` / `admin123`)
- **Bulk CSV Upload & Data Sanitization**: Upload any CSV (including `sample_students.csv` or `students_datafinal.csv`) or click **Load `sample_students.csv`** for instant testing, inspect the column mapping & sanitization log, and view the standardized JSON schema.
- **Full Student Records CRUD & Top 5 Leaderboard**: Create, search, inline-edit, and delete student records, update subject marks, and view the Top 5 students.
- **Performance Report, Chart.js Analytics & Hashed Backups**: Inspect KPIs, Grade Distribution shifts, export `institutional_performance_report.csv`, and export/restore integrity-verified JSON backups.
- **Result Notifications (Mail-Merge)**: Customize email templates, preview per student, open email drafts, or export `result_notifications_mailmerge.csv`.

---

## Evaluation & Grading Formula

Total marks (`100`) combine **Current Marks** (out of `75`) and **Sessional Marks** (out of `25`):

1. **Attendance Marks** (out of `10`):
   $$\text{Attendance Marks} = \left(\frac{\text{Attendance \%}}{100}\right) \times 10$$

2. **Assignment Marks** (out of `10`):
   $$\text{Assignment Marks} = \left(\frac{\text{Assignments Submitted}}{5}\right) \times 10$$

3. **Initial Sessional & Base Total**:
   $$\text{Initial Sessional} = \text{Attendance Marks} + \text{Assignment Marks}$$
   $$\text{Base Total} = \text{Current Marks} + \text{Initial Sessional}$$

4. **Dynamic Grade Thresholds**:
   | Total Marks | Grade |
   | :--- | :--- |
   | `>= 87` | **10** |
   | `>= 75` | **9** |
   | `>= 65` | **8** |
   | `>= 55` | **7** |
   | `>= 45` | **6** |
   | `>= 35` | **5** |
   | `< 35` | **F** |

5. **Grade Upgrade Bonus** (up to `5` marks):
   - For passing students (`Base Grade != F`), the sequential comparison algorithm checks the gap to the next higher grade threshold. If `0 < gap <= 5`, the exact `gap` is awarded as an **Upgrade Bonus**, elevating the student to the higher grade.
   - **Final Sessional Marks** = $\text{Initial Sessional} + \text{Upgrade Bonus}$ (out of `25`).
   - **Final Total Marks** = $\text{Current Marks} + \text{Final Sessional Marks}$ (out of `100`).

---

## Project Structure

```text
sessional-marks-evaluation-system/
├── index.html                # Redirects to select-role.html
├── select-role.html          # Glassmorphism role selection portal
├── login.html                # Role-based authentication screen (RBAC)
├── dashboard.html            # Role-based dynamic dashboard UI
├── styles.css                # Responsive CSS Glassmorphism design system
├── js/
│   ├── storage.js            # Structured LocalStorage hashing & integrity engine
│   ├── evaluator.js          # Dynamic grade thresholding, bonus & predictor logic
│   ├── csv.js                # CSV parser, data sanitization layer & exporters
│   ├── auth.js               # RBAC permissions & signed session authentication
│   ├── analytics.js          # Chart.js visual analytics + native Canvas fallback
│   └── dashboard.js          # Dashboard controller & CRUD/Mail-Merge wiring
├── sample_students.csv       # 15-student validation dataset covering all grade bands
├── students_datafinal.csv    # 55-student batch testing dataset
├── tests/
│   └── verify.mjs            # Automated Node.js verification test suite
├── LICENSE                   # Project license
└── README.md                 # Project documentation
```

---

## Getting Started

1. **Launch directly in browser**:
   - Open `select-role.html` in any modern web browser (all core modules work over `file://` as well as HTTP), **or**
   - Serve locally:
     ```bash
     python -m http.server 8000
     ```
     and open `http://localhost:8000/select-role.html`.

2. **Demo Credentials** (also available via the **Auto-Fill Demo** button on `login.html`):
   | Role | Username | Password |
   | :--- | :--- | :--- |
   | **Admin** | `admin` | `admin123` |
   | **Teacher** | `teacher` | `teacher123` |
   | **Student** | `S101` (or `230211178`, `student`) | `student123` |

3. **Run Automated Verification Tests**:
   ```bash
   node tests/verify.mjs
   ```
   Verifies calculation accuracy across 16 scenarios, CSV sanitization on `sample_students.csv` and `students_datafinal.csv`, structured LocalStorage hashing/tamper detection/CRUD, and RBAC permission enforcement.

---

## License

Distributed under the terms of the [LICENSE](./LICENSE) file.

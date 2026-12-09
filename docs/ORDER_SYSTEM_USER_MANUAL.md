# Order Management System — User Manual & Feature Guide

**System:** ShweTatar Gold & Jewellery — Internal Order Management Module  
**Location:** Sidebar Navigation → **Order** (`/order/*`)  
**Document Purpose:** Complete operational manual, role permissions matrix, lifecycle guide, and feature reference for the current Order System.

---

## 1. System Overview

The **Order Management System** coordinates jewelry stock replenishment and custom/branch orders from initial branch request through inventory checking, supplier quotation sourcing, management (AGM) approval, supplier ordering, warehouse arrival, and final branch receipt closure.

### Key Capabilities
- **Branch Order Creation** with live duplicate/similar-order detection, automatic Myanmar weight conversion (`ကျပ် / ပဲ / ရွေး`), and reference photo attachments.
- **8-Stage Controlled Lifecycle** with role-based transition gates and full audit history (`order_histories`).
- **Supplier Quotation & Costing Workflow** supporting `Youktwat` (gold wastage), `Laukkha` (making charge), arrival lead-time windows, and automatic price history tracking.
- **Management Analytics & Lead-Time Tracking** across branches, statuses, priorities, designs, and inter-stage processing days.
- **Excel (`.xlsx`) Reporting & Export** for both filtered active branch reports and full historical order audits.
- **Built-in Collaboration** via **i-Meeting** order discussion rooms, threaded order **Comments**, and read/unread **Notifications**.

---

## 2. User Roles & Permissions Matrix

Access to Order System pages and workflow actions is governed by the user's assigned **Position** (`user.position.name`).

| Position / Role | Create Orders | Ack & Update Stock | Manage Suppliers & Quotes | Request Approval | Approve Orders | Mark Ordered | Record Arrival | Close Order | Cancel Order | End i-Meeting | View All Comments |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Super Admin** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **AGM** | ✅ | ❌ | Review/Reject | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ |
| **Purchaser** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ |
| **Inventory** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ |
| **Branch Supervisor** | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ | ❌ | Own Orders |
| **Guest** | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |

> [!NOTE]
> - Users must have a **Branch** assigned to their account (`branch_id`) to submit new orders.
> - **Reference Photo Uploads** on an existing order detail page are restricted to the original order creator.

---

## 3. Navigation & Module Map

The Order System is accessible from the main left sidebar under the **Order** menu group, along with drill-down operational pages:

| Menu / Page Name | URL Path | Visibility | Purpose |
| :--- | :--- | :--- | :--- |
| **Add Order** | `/order/add-order` | Authorized roles (`isAuthorized`) | Create a new branch order with similar-order check & weight conversion |
| **Summary** | `/order/dashboard` | All authenticated users | High-level pie chart of order distribution by status |
| **Dashboard** | `/order/order/dashboard` | All authenticated users | Branch status/priority breakdowns, average stage lead-times, design demand matrix, unread comment counts |
| **Export** | `/order/export` | All authenticated users | Filter historical orders by date range & branch and download comprehensive `.xlsx` reports |
| **i-Meeting** | `/order/chats` | Authorized roles (`isAuthorized`) | Active order discussion rooms, meeting notes, status assignments, and badge counter |
| **Comments** | `/order/comment/history` | Authorized roles (`isAuthorized`) | Centralized inbox of unread/read comments across orders |
| **Supplier Config** | `/order/addsupplier` | Purchaser / Inventory / Super Admin | Manage supplier directory, supplier product catalog, and pricing history |
| **Branch Report** | `/order/orders` | Linked from Dashboard | Filterable active orders table, quick Acknowledge, inline comments, and filtered `.xlsx` export |
| **Order Detail** | `/order/detail/?order_id={id}` | Linked from Order Lists / Reports | Complete workspace for a single order (lifecycle actions, quotations, photos, comments, history) |
| **Help Center** | `/help` | All authenticated users | System administrator support contact details |

---

## 4. End-to-End Order Lifecycle

Every order moves sequentially through **7 active/completion stages**, or can be terminated at **Status 8 (Canceled)** with a mandatory reason. Every transition is recorded in the order's audit history (`order_histories`) with timestamp and actor.

```mermaid
flowchart LR
    S1["1. New / Pending<br/>(Branch Creates Order)"] --> S2["2. Acknowledged<br/>(Purchaser / Inventory Acks<br/>& Updates In-Stock Qty)"]
    S2 --> S3["3. Requested<br/>(Purchaser Attaches Supplier<br/>Quotes & Requests AGM)"]
    S3 --> S4["4. Approved<br/>(AGM Selects Supplier,<br/>Sets Date & Note)"]
    S4 --> S5["5. Ordered<br/>(Purchaser Places Order<br/>with Supplier)"]
    S5 --> S6["6. Arrived<br/>(Inventory Records<br/>Arrival Qty)"]
    S6 --> S7["7. Closed<br/>(Branch Supervisor Confirms<br/>Received Qty)"]

    S1 -.->|Cancel with Reason| S8["8. Canceled"]
    S2 -.->|Cancel with Reason| S8
    S3 -.->|Cancel with Reason| S8
    S4 -.->|Cancel with Reason| S8
    S5 -.->|Cancel with Reason| S8
```

### Stage-by-Stage Responsibilities

| Status ID | Stage | Responsible Roles | Required Action / Data |
| :---: | :--- | :--- | :--- |
| **1** | **New / Pending** | Branch Supervisor (or any Creator) | Submit order via **Add Order** (`/order/add-order`). |
| **2** | **Acknowledged (Ack)** | Inventory, Purchaser, Super Admin | Click **Ack** on Order Detail (or Branch Report). Optionally update **Warehouse In-Stock Qty (`instockqty`)**. |
| **3** | **Requested** | Purchaser, Inventory, Super Admin | Attach at least one **Supplier Product quotation** to the order, then click **Request** to submit to AGM/Approver. |
| **4** | **Approved** | AGM, Purchaser, Inventory, Super Admin | Select the winning supplier quotation, enter **Approve Note** and **To-Order Date**, optionally adjust order quantity (`editqty`), and click **Approve**. |
| **5** | **Ordered** | Purchaser, Inventory, Super Admin | Place the order with the approved supplier and click **Order**. |
| **6** | **Arrived** | Inventory, Purchaser, Super Admin | Enter actual **Arrival Quantity (`arqty`)** upon warehouse receipt and click **Arrived**. |
| **7** | **Closed** | Branch Supervisor, Super Admin | Enter final **Branch Received / Close Quantity (`closeqty`)** and click **Close** to complete the ticket. |
| **8** | **Canceled** | AGM, Inventory, Purchaser, Super Admin | Open **Cancel Order**, provide a mandatory **Cancel Reason**, and confirm. |

---

## 5. Feature-by-Feature User Guide

### 5.1 Adding a New Order (`/order/add-order`)

1. Navigate to **Order → Add Order**.
2. Your **Branch** is automatically detected from your user profile.
3. Fill in the order details:
   - **Priority**: Urgency level (color-coded).
   - **Grade**: Product grade classification.
   - **Category (Shop)**: Jewelry category (searchable dropdown).
   - **Quality**: Gold/material quality (searchable dropdown).
   - **Design (Product)**: Design style (searchable dropdown).
   - **Weight (grams)**: Enter numeric weight in grams.
     - *Automatic Conversion:* The system automatically calculates and displays the traditional Myanmar gold weight in **Kyat, Pae, and Yawe (`ကျပ် / ပဲ / ရွေး`)** using `1 Kyat = 16.606 g`, `1 Kyat = 16 Pae`, `1 Pae = 8 Yawe`.
   - **Size**: Ring/chain/bangle size specification.
   - **Quantity (`qty`)**: Minimum `1`.
   - **Counter Stock (`counterstock`)**: Current available stock at the branch counter.
   - **Sell Rate (`sell_rate`)**: Current sales velocity/rate.
   - **Detail**: Specific design details (up to 1,000 characters).
   - **Note**: Reason or special instructions for the order (up to 2,000 characters).
   - **Product Reference Image** *(Optional)*: Upload a reference photo (image formats, max **2 MB**).
4. **Live Similar Order Check (Duplicate Prevention):**
   - As you select Category, Quality, Design, and Weight, the system automatically searches up to 50 recent orders from your branch matching those criteria and displays them in a side/reference panel with their status, quantity, and date. Review this list before submitting to avoid duplicate requests.
5. Click **Submit / Create Order**. The order is created at **Status 1** and assigned a unique Order ID.

---

### 5.2 Order Detail Workspace (`/order/detail/?order_id={id}`)

Clicking any order from the Branch Report, Order List, Comments, or i-Meeting opens the **Order Detail** workspace.

#### A. Order Summary & Reference Photos
- Displays full specifications (Branch, Category, Design, Quality, Grade, Priority, Weight, Size, Qty, Counter Stock, Sell Rate, Note, Current Status).
- **Uploading Additional Photos**: The original order creator can upload additional product reference photos (max **1 MB** per upload).

#### B. Inventory Check & Stock Update (Status 1 → 2)
1. When an order is at **Status 1**, Inventory/Purchaser clicks **Ack** to acknowledge receipt (moves order to **Status 2**).
2. At **Status 2**, Inventory/Purchaser can enter the current warehouse stock count (`instockqty`) and click **Update Inventory Stock**. This logs an audit entry in Order History.

#### C. Supplier Quotations & Requesting Approval (Status 2 → 3)
Before requesting approval, at least one supplier quotation must be attached to the order:
1. **Matching Existing Supplier Products**: The system automatically lists non-rejected `SupplierProduct` entries matching the order's **Quality** and within **±0.05 g** of the order's **Weight**. You can filter these by detail keyword.
   - Click **Add to Request** to attach a matching supplier quotation (`RequestedOrder`).
   - Authorized approvers can **Reject** an outdated/invalid supplier product with a mandatory `reject_note`.
2. **Creating or Editing a Supplier Product Inline**:
   - Toggle the supplier product form to add a new quotation with: Supplier, Quality, Design, Detail, Color, Weight (g & KPY), Product Remark, Min/Max Arrival Dates, **Youktwat** (wastage in g & KPY), and **Laukkha** (making charge).
   - Saving automatically attaches the quotation to the order and records a snapshot in `SupplierProductPriceHistory` whenever `Youktwat` or `Laukkha` is greater than `0`.
3. Click **Request** to submit the attached quotations to the AGM/Approver (**Status 3**).
   - *Validation:* If no supplier quotation is attached, the system blocks the transition with `"Nothing found Supplier Data!"`.

#### D. Order Approval (Status 3 → 4)
1. An Approver (`AGM`, `Purchaser`, `Inventory`, or `Super Admin`) reviews the attached supplier quotations.
2. Select the winning supplier quotation.
3. Enter:
   - **Approve Note** *(required)*
   - **To-Order Date** *(required)*
   - **Edit Quantity** *(optional)*: If adjusted, the order's `qty` is updated and `"Changed Order Quantity X to Y"` is recorded in `OrderHistory`.
4. Click **Approve**. The system locks the selected supplier's `youktwat`, `youktwat_in_kpy`, and `laukkha` into the `ApprovedOrder` record and moves the order to **Status 4**.

#### E. Ordering, Arrival, Closure & Cancellation (Status 4 → 7 / 8)
- **Order (Status 4 → 5):** Purchaser/Inventory clicks **Order** once the order is placed with the supplier.
- **Arrived (Status 5 → 6):** Inventory/Purchaser enters the **Arrival Quantity (`arqty`)** and clicks **Arrived**.
- **Close (Status 6 → 7):** Branch Supervisor (or Super Admin) enters the **Close/Received Quantity (`closeqty`)** and clicks **Close**.
- **Cancel (Any active stage → 8):** Authorized cancellers open **Cancel Order**, enter a mandatory **Cancel Reason**, and confirm. The reason is permanently stored in `OrderHistory`.

#### F. Order History Timeline
- Open the **History** modal to view a chronological log of every status change, stock update, quantity modification, and cancellation remark along with the responsible user and timestamp.

---

### 5.3 Order Summary (`/order/dashboard`)

- Displays an interactive **Highcharts Pie Chart** showing the percentage and count distribution of all orders grouped by current **Status**.
- Includes built-in chart export options (PNG, JPEG, PDF, SVG, CSV) via the chart menu icon.

---

### 5.4 Order Dashboard & Analytics (`/order/order/dashboard`)

The primary management analytics view featuring:
1. **Date Range Filter**: Filter all dashboard widgets by **Start Date** and **End Date**.
2. **Branch Orders by Status**: Select any Status from the dropdown to see order counts per branch. Clicking any branch row drills directly into **Branch Report** pre-filtered by that branch, status, and date range.
3. **Branch Orders by Priority**: Select any Priority to compare urgent vs. normal workload per branch, with clickable drill-down to **Branch Report**.
4. **Average Process Lead-Time (Days)** (*excludes Canceled orders*):
   - **Total Orders** count
   - **Add → Ack** (average days from creation to acknowledgement)
   - **Ack → Request** (average days from acknowledgement to supplier quotation request)
   - **Request → Approve** (average days waiting for approval)
   - **Approve → Ordered** (average days to place order with supplier)
   - **Ordered → Arrived** (average supplier production/delivery days)
   - **Delivered → Success** (average days from arrival to branch closure)
5. **Cross-Branch Product Demand Matrix**: Aggregates ordered quantities grouped by **Design** and **Weight** across all branches side-by-side.
6. **Unread Comments Summary**: Lists every user alongside their count of unread comments on their orders.

---

### 5.5 Branch Report & Active Order Management (`/order/orders`)

Accessible via the **Branch Report Detail** / **All Branch Report** buttons on the Dashboard:
- **Rolling Visibility Rule**: Displays all active orders (Statuses 1–6) plus **Closed (Status 7)** and **Canceled (Status 8)** orders updated within the **last 7 days** (keeping the active workspace fast and uncluttered).
- **Multi-Criteria Filtering**: Filter simultaneously by Branch, Status, Priority, Grade, Design, Quality, Detail keyword, and Start/End Date (all preserved in URL query parameters for easy sharing).
- **Quick Actions**:
  - Purchasers can click **Ack** directly on Status 1 rows.
  - Open inline **Comments & Replies** modal for any order without leaving the list.
  - Click any order to open the full **Order Detail** workspace.
- **Filtered Excel Export**: Click **Export** to download the currently filtered result set as an `.xlsx` file (`ddmmyyyy_hhmmss-branch-report.xlsx`) with 11 operational columns.

---

### 5.6 Full Order History & Excel Export (`/order/export`)

Use this page for full historical reporting (including Closed and Canceled orders older than 7 days):
1. Select optional **Start Date**, **End Date**, and **Branch** filters.
2. Preview the matching paginated records on screen (10 per page).
3. Click **Export** to generate and download an **18-column Excel (`.xlsx`) workbook** containing:
   - Order Date (`Order တင်သည့်ရက်`), Branch, Shop (Category), Product (Design), Detail Design, Size, Quantity, Weight, Order Note, Grade (`ပစ္စည်းအမျိုးအစား`), Current Status
   - **Approve Remark**, **Supplier Arrival Date**, **Arrival Quantity**, **Branch Received Qty**, **Branch Received Remark**, **Branch Received Date**, and **Cancel Remark**.

---

### 5.7 i-Meeting Collaboration (`/order/chats`)

**i-Meeting** provides dedicated discussion rooms for orders that require cross-team alignment (e.g., design clarifications, pricing negotiations, or urgent escalations).

- **Creating / Reopening an i-Meeting**:
  - From an order's **Order Detail** page, click **Create i-Meeting**, enter a **Meeting Title**, and submit.
  - If a closed meeting already exists for that order, submitting a new title reopens it (`completed = 0`).
- **Sidebar Notification Badge**:
  - **AGM / Super Admin** sees the total count of all open i-Meetings across the company.
  - Other authorized users see the count of open i-Meetings they created.
- **Participating & Recording Decisions**:
  - Expand any active meeting room to post comments and threaded replies.
  - Record an official **Meeting Note** and assign a target **Order Status** (`assign_id`).
- **Ending an i-Meeting** (`Super Admin`, `AGM`, `Inventory`, `Purchaser`):
  - If the order's current status matches the meeting's assigned target status, clicking **Complete** closes the meeting immediately.
  - If the statuses do not match, the system requires a **Reason** before closing/canceling the meeting.

---

### 5.8 Comments & Notifications (`/order/comment/history`)

- **Order Comments**: Any authorized user can post comments and threaded replies on an order (from Order Detail, Branch Report, or i-Meeting).
- **Comments Inbox (`/order/comment/history`)**:
  - Shows a live count of **Unread Comments**.
  - **Super Admin, AGM, Purchaser, and Inventory** (`isAllCommentReader`) see all comments posted by other users across all orders.
  - **Branch Supervisors** see comments posted by others on orders they personally created.
  - Clicking a comment automatically marks it as **Read** (creating a `Notification` read receipt) and redirects directly to that order's **Order Detail** page.

---

### 5.9 Supplier Configuration (`/order/addsupplier`)

Restricted to **Purchaser**, **Inventory**, and **Super Admin**:
1. **Supplier Directory**:
   - Create and view suppliers with **Name**, **Address**, **Phone**, **Error Rate**, and **Remark**.
2. **Supplier Product Catalog & Pricing**:
   - Register standard supplier products with Supplier, Quality, Design, Detail, Color, Weight (g & KPY), Product Remark, **Youktwat** (wastage), and **Laukkha** (making charge).
   - **Updating Prices**: Edit any supplier product's `Youktwat`, `Laukkha`, and remark. Every price update automatically appends a historical record to `SupplierProductPriceHistory` for cost auditing.

---

## 6. Troubleshooting & Frequently Asked Questions

| Issue / Symptom | Cause | Resolution |
| :--- | :--- | :--- |
| **"Your account is not assigned to a branch."** when creating an order | Your user profile has no `branch_id` configured. | Contact an IT/System Administrator to assign your account to a branch. |
| **"Nothing found Supplier Data!"** when clicking **Request** | No supplier quotation has been attached to the order yet. | Attach an existing matching Supplier Product or create a new one in the Order Detail page before clicking **Request**. |
| **Cannot upload a photo on Order Detail** | Only the original creator of the order can upload additional photos (max 1 MB). | Ask the user who created the order to upload the photo, or attach the photo during initial order creation (max 2 MB). |
| **Closed or Canceled orders are missing from Branch Report (`/order/orders`)** | Branch Report intentionally shows Closed/Canceled orders only for **7 days** after their last update. | Use **Order → Export** (`/order/export`) to view and export all historical Closed and Canceled orders. |
| **Cannot see "Add Order" or "Supplier Config" in the sidebar** | Menu items are hidden based on your Position role. | Check Section 2 (Roles & Permissions Matrix) and contact System Admin if your position needs updating. |

---

## 7. Support Contact

For technical issues, account branch assignment, or role permission updates, visit **Help Center** (`/help`) or contact the System Administrators:
- **Phone:** `09977075447`
- **Email:** `it@shwetatar.org`, `paingoaksoe@shwetatar.org`

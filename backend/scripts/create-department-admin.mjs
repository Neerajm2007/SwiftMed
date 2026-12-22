import readline from "node:readline";
import dotenv from "dotenv";
import mongoose from "mongoose";
import User from "../src/models/User.js";
import Hospital from "../src/models/Hospital.js";
import Department from "../src/models/Department.js";
import DepartmentAdmin from "../src/models/DepartmentAdmin.js";

dotenv.config({ path: new URL("../.env", import.meta.url) });

const HOSPITAL_NAME = /akshara/i;
const DEPARTMENT_NAME = /dermatology/i;
const BASE_URL = "http://localhost:5000";

function ask(rl, promptText) {
  return new Promise((resolve) => rl.question(promptText, resolve));
}

function askHidden(promptText) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });
    const origWrite = rl._writeToOutput;
    rl._writeToOutput = function writeMuted(str) {
      if (str.includes(promptText)) {
        origWrite.call(this, str);
      } else if (str === "\n" || str === "\r\n") {
        origWrite.call(this, str);
      }
    };
    rl.question(promptText, (answer) => {
      rl.close();
      process.stdout.write("\n");
      resolve(answer);
    });
  });
}

async function main() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  console.log("\n=== SwiftMed: Create Department Admin (Akshara Hospital / Dermatology) ===\n");
  const fullName = (await ask(rl, "Full Name: ")).trim();
  const email = (await ask(rl, "Email Address: ")).trim().toLowerCase();
  const phone = (await ask(rl, "Phone Number (7-20 digits): ")).trim();
  rl.close();

  const password = await askHidden("Password (hidden, min 8 chars): ");

  if (!fullName) {
    throw new Error("Full Name is required.");
  }
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    throw new Error("Please enter a valid email address.");
  }
  if (!/^[0-9+\-\s]{7,20}$/.test(phone)) {
    throw new Error("Please enter a valid phone number (7-20 digits).");
  }
  if (!password || password.length < 8) {
    throw new Error("Password must be at least 8 characters long.");
  }

  await mongoose.connect(process.env.MONGO_URI);

  const [hospital, superAdmin] = await Promise.all([
    Hospital.findOne({ name: HOSPITAL_NAME }).lean(),
    User.findOne({ role: "super_admin", isActive: true }).select("_id").lean(),
  ]);
  if (!hospital) {
    throw new Error("Akshara Hospital was not found in MongoDB.");
  }
  if (!superAdmin) {
    throw new Error("No active super_admin user found for assignedBy.");
  }

  const department = await Department.findOne({
    hospitalId: hospital._id,
    name: DEPARTMENT_NAME,
  }).lean();
  if (!department) {
    throw new Error("Dermatology department at Akshara Hospital was not found.");
  }

  const existingEmail = await User.findOne({ email }).select("_id").lean();
  if (existingEmail) {
    throw new Error("An account with that email already exists. Aborting without changes.");
  }

  const existingActiveDeptAdmin = await DepartmentAdmin.findOne({
    departmentId: department._id,
    isActive: true,
  })
    .select("_id")
    .lean();
  if (existingActiveDeptAdmin) {
    throw new Error(
      "An active Department Admin is already assigned to Dermatology. Aborting without changes."
    );
  }

  // User pre("save") hook hashes passwordHash using bcryptjs automatically
  const user = await User.create({
    name: fullName,
    email,
    phone,
    passwordHash: password,
    role: "department_admin",
    isActive: true,
  });

  let deptAdmin;
  try {
    deptAdmin = await DepartmentAdmin.create({
      userId: user._id,
      hospitalId: hospital._id,
      departmentId: department._id,
      assignedBy: superAdmin._id,
      isActive: true,
    });
  } catch (err) {
    await User.deleteOne({ _id: user._id });
    throw err;
  }

  console.log("\n--- Account Created ---");
  console.log(`Name: ${user.name}`);
  console.log(`Email: ${user.email}`);
  console.log(`Role: ${user.role}`);
  console.log(`Hospital: ${hospital.name} (${hospital._id})`);
  console.log(`Department: ${department.name} (${department._id})`);
  console.log(`DepartmentAdmin ID: ${deptAdmin._id}`);

  // Verify live login without printing password or token
  const loginRes = await fetch(`${BASE_URL}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, portal: "department_admin" }),
  });
  const loginBody = await loginRes.json();
  const token = loginBody?.data?.token;
  console.log(
    `Login Verify: ${loginRes.ok && token ? "PASS" : "FAIL"} (HTTP ${loginRes.status}, role=${loginBody?.data?.user?.role || "unknown"})`
  );

  if (token) {
    const dashRes = await fetch(`${BASE_URL}/api/v1/department-admin/dashboard`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const dashBody = await dashRes.json();
    console.log(
      `Dashboard Access Verify: ${dashRes.ok ? "PASS" : "FAIL"} (HTTP ${dashRes.status}, department=${dashBody?.data?.department?.name || dashBody?.data?.departmentAdmin?.departmentId?.name || "loaded"})`
    );
  }

  console.log("\nLogin URL:     http://localhost:5000/department-admin/login");
  console.log("Dashboard URL: http://localhost:5000/department-admin/dashboard\n");
}

main()
  .catch((err) => {
    console.error("\nError:", err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });

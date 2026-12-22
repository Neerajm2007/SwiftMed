import readline from "node:readline";
import dotenv from "dotenv";
import mongoose from "mongoose";
import User from "../src/models/User.js";
import Hospital from "../src/models/Hospital.js";
import Department from "../src/models/Department.js";
import DepartmentAdmin from "../src/models/DepartmentAdmin.js";

dotenv.config({ path: new URL("../.env", import.meta.url) });

const BASE_URL = "http://localhost:5000";

function ask(promptText) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    rl.question(promptText, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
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
      if (str.includes(promptText) || str === "\n" || str === "\r\n") {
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
  console.log("\n=== SwiftMed: Reset Dermatology Department Admin Password ===\n");

  const email = (await ask("Existing Department Admin Email: "))
    .trim()
    .toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    throw new Error("Please enter a valid email address.");
  }

  await mongoose.connect(process.env.MONGO_URI);

  const user = await User.findOne({ email }).select("+passwordHash");
  if (!user) {
    throw new Error(`No account found for email: ${email}`);
  }
  if (user.role !== "department_admin") {
    throw new Error(
      `Account role is '${user.role}', not 'department_admin'. Aborting without changes.`
    );
  }

  const deptAdmin = await DepartmentAdmin.findOne({
    userId: user._id,
    isActive: true,
  })
    .populate("departmentId", "name")
    .populate("hospitalId", "name")
    .lean();

  if (
    !deptAdmin ||
    !/dermatology/i.test(String(deptAdmin.departmentId?.name || ""))
  ) {
    throw new Error(
      "This Department Admin account is not actively assigned to Dermatology. Aborting without changes."
    );
  }

  console.log(
    `Found: ${user.name} (${user.email}) — ${deptAdmin.departmentId?.name} @ ${deptAdmin.hospitalId?.name}`
  );

  const newPassword = await askHidden("New Password (hidden, min 8 chars): ");
  if (!newPassword || newPassword.length < 8) {
    throw new Error("Password must be at least 8 characters long.");
  }

  const confirmPassword = await askHidden("Confirm New Password (hidden): ");
  if (newPassword !== confirmPassword) {
    throw new Error("Passwords do not match. Aborting without changes.");
  }

  // User pre("save") hook hashes passwordHash using bcryptjs automatically
  user.passwordHash = newPassword;
  await user.save();

  console.log("\nPassword updated successfully (only passwordHash was modified).");

  // Verify live login against the existing auth system (no password/token printed)
  const loginRes = await fetch(`${BASE_URL}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: user.email,
      password: newPassword,
      portal: "department_admin",
    }),
  });
  const loginBody = await loginRes.json();
  const ok = Boolean(loginRes.ok && loginBody?.data?.token);
  console.log(
    `Login Verify: ${ok ? "PASS" : "FAIL"} (HTTP ${loginRes.status}, role=${
      loginBody?.data?.user?.role || "unknown"
    })`
  );
  console.log("Login URL: http://localhost:5000/department-admin/login\n");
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

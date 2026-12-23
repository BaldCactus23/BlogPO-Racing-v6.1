import json
from pathlib import Path

import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parents[1]
source = ROOT / "verification" / "drive.json"
data = json.loads(source.read_text(encoding="utf-8"))
log = data["log"]
time = [row["time"] for row in log]
speed = [row["kmh"] for row in log]

plt.style.use("seaborn-v0_8-whitegrid")
fig, ax = plt.subplots(figsize=(12, 6.75), dpi=144)
ax.plot(time, speed, color="#c71555", linewidth=2.8, label="Actual game physics")
ax.fill_between(time, speed, color="#c71555", alpha=0.09)
for moment in (2, 5, 11.5, 15):
    row = min(log, key=lambda item: abs(item["time"] - moment))
    ax.scatter(row["time"], row["kmh"], color="#153f4b", s=42, zorder=3)
    ax.annotate(f'{row["time"]:g} s  ·  {row["kmh"]:g} km/h', (row["time"], row["kmh"]),
                xytext=(7, 9), textcoords="offset points", fontsize=10, color="#153f4b")
ax.axvline(data["lap"], color="#d9a91f", linestyle="--", linewidth=1.6, label=f'Lap 2 · {data["lap"]:.3f} s')
ax.axvline(data["finish"], color="#267f72", linestyle="--", linewidth=1.6, label=f'Finish · {data["finish"]:.3f} s')
ax.set_title("BlogPO Racing v6.1 · Clean 2 × 900 m run", fontsize=18, weight="bold", pad=16)
ax.set_xlabel("Simulation time, s", fontsize=12)
ax.set_ylabel("Speed, km/h", fontsize=12)
ax.set_xlim(0, max(time) + 1)
ax.set_ylim(0, max(speed) + 18)
ax.legend(loc="lower right", frameon=True)
fig.text(0.01, 0.015, "No traffic, opponents or gifts · fixed simulation step 1/60 s · measured from src/game/drive.ts", fontsize=9, color="#52666c")
fig.tight_layout(rect=(0, 0.035, 1, 1))
out = ROOT / "verification" / "speed-profile.png"
fig.savefig(out, bbox_inches="tight")
print(out)

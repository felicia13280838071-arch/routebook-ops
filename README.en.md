[![Routebook Ops · Open the interactive demo](docs/cover.jpg)](https://felicia13280838071-arch.github.io/routebook-ops/)

# Routebook Ops

Two crews leave the same town. A snow closure affects only one of them. Which appointments should stay locked, who needs to check the backup location, and what does the next shift receive?

[**▶ Live demo · no sign-in**](https://felicia13280838071-arch.github.io/routebook-ops/) · [Download for offline use](https://github.com/felicia13280838071-arch/routebook-ops/raw/refs/heads/main/docs/index.html) · [中文说明](README.md) · [Design notes in Chinese](docs/architecture.md)

The interface is in Simplified Chinese. The interactive drill uses fictional data and runs entirely in a browser. Try it online or open `docs/index.html` locally. No account, API keys or build are required.

1. Start with **冬季试驾** (winter drive) and A. Trigger **模拟果子沟临时封路**. Switch to B to inspect the unaffected itinerary.
2. Return to A. Check the confirmation box and apply the backup. A advances to V2, the two handoffs stay locked and B stays on V1.
3. Open **版本记录** for history or **导出执行单** to copy or download the crew brief. Reload to start over. Try **外景拍摄** (film shoot) or **团队考察** (field visit) for different constraints.

## Run the full app locally

Describe the trip or upload a brief, then select **生成路书**. The local app supports side-by-side maps and an editable Word export.

![Local route planner](docs/planner.png)

Recommended tools are Bash, Python 3.14, Node.js 24 and npm 11. First launch installs pinned dependencies and creates a local `.env` only if absent.

```sh
git clone https://github.com/felicia13280838071-arch/routebook-ops.git
cd routebook-ops
bash scripts/start.sh --demo
```

Open [the planner](http://127.0.0.1:3005/) or [the workspace](http://127.0.0.1:3005/workspace). Only the preset example and seeded projects use simulated planning data. Stop with Ctrl+C.

To plan real routes, set `AMAP_WEB_SERVICE_KEY` plus `KIMI_API_KEY` or `DEEPSEEK_API_KEY` in `.env`, then run `bash scripts/start.sh`. Kimi takes precedence if both keys are present. Provider usage may be billed.

The model prepares the search and reviews the mapped routes with the available evidence. Amap supplies current district weather and forecasts for each stop. Driving routes include sampled battery swap locations within 5 km of the road trace. Check access, detours and inventory with the operator. Refresh the data in the draft or workspace. Earlier AI advice retains its original timestamp.

Ask for alternative itineraries to compare them separately from parallel crews. Open the decision book from the planning result or workspace to compare overview maps, daily travel times, dated forecasts, venue constraints and contingency plans. Download the reviewed version as editable Word. This local feature requests additional map snapshots and reuses the last weather and station observations. Review names, ticket quotes and sources before sharing.

- The planner accepts text, DOCX or text-based PDF up to 10 MB. Review the extracted text locally before submitting it to the model. Disabling public search still sends the request to the model and location queries to Amap.
- Up to six driving or walking routes per request, each with two to eight stops, within Amap coverage. The full app uses Amap geometry, distance, time estimates and available toll data.
- The workspace keeps route versions, crew tasks, observations, incident notes and local manual excerpts in SQLite. Bookable, matching quotes are entered by hand. No live booking integration.
- Monitoring requires a running local backend. Forecasts and recalculated traffic are clues for a human operator. Verify access, weather, prices and restrictions directly before departure.

The full service is single-user and has no sign-in or project access controls. Keep it on localhost. Use only authorized, redacted content. This independent project has no corporate endorsement. See [image credits](README.md#图片来源). No open-source license has been selected for the project code.

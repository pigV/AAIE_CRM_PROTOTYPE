# AAIE CRM Prototype · 紫色第二版

以公司的紫色为品牌基础，围绕顾问的待办和学生办理流程重新设计。保留原型全部业务模块及关键交互。

## 第一批 · 统一框架与首次申请

从「工作台」生成家长链接，演练提交建档、合同签署与归档、申请材料审核。操作在同一原型会话内回读。

[可点击单文件版](crm-redesign-demo.html) · [本批覆盖表](docs/first-intake/coverage.md) · [本批浏览器验收](qa/first-intake-browser-results.json)

## 学生管理交付记录

[源码梳理与覆盖清单](docs/student-management/logic-and-coverage.md) · [学生路由索引](docs/student-management/routes.md) · [当前浏览器验收](qa/student-workbench-results.json)

## 打开

直接用浏览器打开 `index.html`，保留同目录 CSS/JavaScript 文件；或单独打开 `crm-redesign-demo.html`。

本地开发预览：

```sh
python3 qa/preview-server.py
```

访问 `http://127.0.0.1:9137/index.html`。预览服务只提供原型文件，不接入 CRM 服务或真实业务数据。

## 紫色原型历史版本调整

- 紫色品牌导航、白色业务画布、独立业务状态色。
- 逾期待办入口、功能搜索、可折叠模块导航。
- 学生详情按源系统重排为 12 个业务分区（学生资料 + 11 个业务 Tab），手机端使用下拉选择器进入全部分区。
- 增大正文、表格、按钮与表单；键盘焦点可见，对话框操作区在手机视口中保留。

## 业务完整性

26个源码模块、5类补充场景、89个独立页面状态全部保留。`data.js` 与第一版逐字节一致。

学生档案、材料、学校方案、Offer、COE/OSHC、签证、转学升学、高等教育、合同、收入佣金、家长协作、学校课程、内容运营、Agent Reach、文件、数据更新、报表和系统管理均有入口。

[业务覆盖](BUSINESS-COVERAGE.md) · [学生模块源码对齐表](STUDENT-PARITY.md) · [设计说明](DESIGN.md) · [验收记录](VALIDATION.md)

## 历史版本验收

学生管理模块按源系统重新对齐：列表列、工具栏、筛选、汇总卡片与 12 个详情分区逐项一致；`fields.py` 的 11 个资料分区、105 个字段逐项一致。详见 [学生模块源码对齐表](STUDENT-PARITY.md)。

紫色第二版通过237项浏览器检查，并补充通过91项单文件版检查：89个页面状态、89个手机页面宽度检查、关键业务流程、角色预览、导航、表单、360/390/768/1440宽度与品牌样式。

[本次逐项结果](qa/purple-results.json) · [源码模块对照](qa/module-coverage.json)

![紫色工作台](qa/dashboard-preview.jpg)

保留的 `qa/verify.cjs` 与 `qa/review-checks.cjs` 是可复用的业务回归脚本，需要 Node.js、Playwright 及 Chrome/Chromium。通过 `PROTOTYPE_BASE_URL` 可指定测试地址，`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 可指定已有浏览器。此次实际验收通过 Codex 内置浏览器完成，结果保存在 `purple-results.json`。

## 范围

全部人物、学校、金额和状态均为虚构示例。操作仅更新当前页面内存，刷新恢复。角色切换只演示界面权限，正式服务端权限、微信认证、签署证据、PDF/Office生成、OCR/AI、财务算法、NAS/Drive、采集和备份恢复仍需接入正式CRM服务。

## 第 2 批 · 录取、入学及学生后续办理

打开 [离线原型](crm-redesign-demo.html#admissions)，或在工作台选择「录取与入学」。从周子涵体验公校志愿和 Offer，从许安然体验转学分支，从顾思远体验校内升学，从沈一诺体验高等教育申请。

- [功能覆盖表与生产源码对照](docs/second-intake/coverage.md)
- [浏览器验收记录与截图](docs/second-intake/browser-acceptance.md)

## 第 3 批 · 财务与合同中心

打开 [离线财务原型](crm-redesign-demo.html#revenue) 或 [目录版财务入口](index.html#revenue)。从许安然的原周期演练实收、收据和退款，从林知遥（FIN01）的档案核对佣金申领、机构发票及逐行核销。家长合同沿用学生档案的签署入口。模板管理可查看条款、版本及发布历史。

[生产业务逻辑](docs/third-intake/module-logic.md) · [页面设计](docs/third-intake/page-design.md) · [功能覆盖](docs/third-intake/coverage.md) · [浏览器验收](docs/third-intake/browser-acceptance.md)

第 3 批使用虚构 `published_v2` 配置，同时保留旧合同生成失败的演示选项。演示状态在当前页面保留，刷新恢复样例。

## 第 4 批 · 学校、内容和系统运营

[打开学校资源](crm-redesign-demo.html#schools) · [打开备份与恢复](crm-redesign-demo.html#system/backup) · [生产业务逻辑](docs/fourth-intake/module-logic.md) · [桌面与手机方案](docs/fourth-intake/page-design.md) · [功能覆盖](docs/fourth-intake/coverage.md) · [浏览器验收](docs/fourth-intake/browser-acceptance.md)

第 4 批使用虚构数据演示学校来源与数据发布、内容提取与外部任务、文件审核、账号和系统运营。备份与 SAFEBOX 可查看模拟检查及保护点回执，恢复执行已锁定。目录版从 `index.html` 打开。

## 四批整体验收

[可点击离线版](crm-redesign-demo.html) · [已确认联动方案](docs/integration-acceptance/plan.md) · [统一功能覆盖](docs/integration-acceptance/coverage.md) · [浏览器验收](docs/integration-acceptance/browser-acceptance.md)

使用同一个家长新建档案核对材料、学校方案、录取、付款与 CoE、签证、合同、客户账务及机构佣金。工作台和提醒可进入原业务记录。全部证据基于虚构数据。

## 补齐第 1 批 · 学生案件和归属

从左侧「转学办理」打开转学建案及验收档案，或从学生档案进入转学、升学工作区。案件、财务凭证和合同历史均可按轮次回查。手机在业务菜单进入相同档案。

[目录版](index.html) · [单文件版](crm-redesign-demo.html) · [统一功能覆盖表](docs/integration-acceptance/coverage.md) · [浏览器验收](docs/student-case-closure/browser-acceptance.md)

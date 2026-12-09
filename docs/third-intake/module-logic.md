# 第 3 批 · 财务与合同中心 · 生产模块与业务逻辑

**供确认 · 2026 年 12 月 9 日（墨尔本）**

## 1. 源码基线与权限

- 生产源码目录为 `/Volumes/Data/AAIE_CRM/main`，本轮读取的提交为 `e180a903c645231431c1ee10259a59757910e80f`（Sync production commission workflows and student list layout）。生产工作树有 52 个已跟踪测试文件的未提交改动或删除，业务源码和迁移无已跟踪差异。另有未跟踪的 `AGENTS.md` 和 `releases/`。按工作树现行规则读取源码，未以修改中的测试作为生产行为依据。
- 原型基线为 `848668e009d8918982a642f6d3421def80654c84`，与本地 `origin/main` 引用一致。原型仓库规则文件实际为 `AGENT.md`。已读取技能与 Data 两级生产规则。前批事实参考 [第 1 批覆盖](../first-intake/coverage.md)、[第 2 批覆盖](../second-intake/coverage.md) 和 [第 2 批浏览器验收](../second-intake/browser-acceptance.md)。
- 下列代码位置以生产源码目录为根，采用 `文件:行号`。规则来自路由、控制器、权限、读模型、服务和数据库定义。当前生产实例的配置、账户权限、已登记迁移、存量数据及外部服务未读取。开关记录的是代码判定及可演练条件。
- `app.py:27733` 注册收入与佣金路由，`app.py:28346` 把桌面、手机及摘要 API 归入 `revenue_commission`。Admin 自动可访问。其他员工须有正式模块授权。Parent 不可访问。岗位名「财务」本身不授予权限。大多数通用写操作要求 POST、有效 CSRF、桌面视图和相应操作权限。学校佣金的操作另核 Admin 白名单、机构范围与阶段。家长合同中心走独立模块及对象权限，详见家长合同章节。依据 `revenue/access_policy.py:9,40,56,76`、`app.py:2456,27722,30479`。
- 手机提供 `/mobile/revenue`、`/mobile/revenue/cases`、`/mobile/revenue/cases/{case}` 和历史收款核对入口。通用财务 POST 与学校专用操作在手机视图拒绝。合同创建是手机快捷项，仍用合同独立权限。依据 `app.py:27748,30479,31833`、`mobile/permissions/policy.py:30`。

| 开关或门禁 | 源码行为 |
| --- | --- |
| Revenue 模块状态及旧高教切换 | `revenue_module_state` 用于自动财务接入和旧 HE 写门禁。自动接入校验 `active` 及 cutover；`active` 或 `read_only` 时旧 HE 写关闭。后台初始化入口仅提供方案和接入检查。见 `app.py:29547`、`revenue/operational_integration.py:8`、`revenue/access_policy.py:85`。 |
| 学校佣金试点 | `school-commission-pilot.json` 的环境、`enabled`、`admin_ids`、授权学校/付款主体、阶段和可选模式共同决定权限。阶段顺序 `contracts → preview → invoicing → settlement`，学校个别阶段受全局阶段上限约束，可暂停。合同接入需 `contract_intake`，自助配置需 `self_service`。州／领地名单、付款主体映射、活动关系及模拟标记均影响范围。缺失、无效配置默认关闭，试点读取权限另行判断。依据 `app.py:2456,29655`、`revenue/school_commission_pilot.py:9,43,114,167,229`。 |
| 演练、正式签发和邮件 | `AAIE_SCHOOL_COMMISSION_FORMAL_REHEARSAL`、演练 policy、运行目录/库身份及业务写门禁共同决定演练分支。邮件另有 mock、SMTP 试点、`AAIE_SCHOOL_INVOICE_MAIL_RELEASE` 和付款主体投递路径。实际付款主体邮件须同时达到 `AAIE_COMMISSION_PAYER_MAIL_CONFIGURED`、`AAIE_COMMISSION_PAYER_MAIL_ENABLED` 及运行配置核验条件。对应签发仍需阶段、资料与文件归档。依据 `app.py:2357–2455,30270,31057–31062`。 |
| 机构单据类型与 schema | 州教育局付款主体/正式发票及维州 RCTI 分别受迁移 `044`、`045` 和运行分支约束。VIC RCTI、NSW 只申领分支拦截 AAIE 开票，ACT 使用初始发票及核定流程。依据 `app.py:29685,31177,31221,31458`、`revenue/authority_formal.py:24,344`、`revenue/vic_rcti_reconciliation.py:29`。 |

## 2. 账务关系和读取口径

同一个学生编号可对应多个申请周期。先定位学生、轮次及商业 Case，再沿收费项目、适用合同、到账分配、收据快照和退款证据回查。录取侧另沿最终录取／转学目标查看付款要求和证据确认。机构侧沿入学组件、学校或教育机构、正式付款主体、合同条件版本、佣金行／申领、发票行和机构到账分配回查。家长服务合同和机构佣金合同分别保存，也分别校验权限。

| 概念 | 追溯主键及口径 |
| --- | --- |
| 客户应收、实收、收据、退款 | 收费项通过迁移 `034` 的合同关系及 `056` 的签证关系定位。客户到账分配是付款与收费项的关系。收据快照通过付款与分配回读。退款通过原付款及退款分配关联，历史收款核对独立保留。 |
| 录取付款证据、学费和入学事实 | 当前最终录取或目标分支的付款确认、CoE、实际入学事实及已核对学费有不同的对象与用途。凭证存在、是否确认、是否满足佣金条件分别显示。 |
| 机构到账、寄送、催款、核销 | 正式发票和原版 PDF 是签发档案。邮件投递、机构收件、银行到账、逐行分配及核销分别读回。对账列表的异常总数含多种记录。依据 `revenue/read_models.py:592,1635`、`revenue/toorak_settlement.py:52,234,261,339`。 |

## 3. 客户财务、合同收费和 Offer 付款

### 收费与佣金档案、收费项目和实收

- **入口和权限**。学生详情财务区链接到 `/revenue/cases?student=<学生编号>`，桌面还可从收入与佣金进入档案、个案工作台、`/revenue/billing` 客户收费总表及 `/revenue/cases/<uid>/billing` 个案收费。手机有收入入口、档案与个案详情，财务写操作仅桌面接受 POST。Admin 自动有模块权限，其他岗位须拥有 `revenue_commission` 授权，家长没有该模块入口。个案提交复核收费 UID 或付款 UID 是否属于 URL 档案。普通收款、收据和客户实退走模块操作权限。另有 Admin 专用的通用 `financial/refund` 动作名，两者权限不可套用。依据 `app.py:27734-27755,29613-29652,30474-30487,30605-30640,61754-61771`，`revenue/access_policy.py:40-82`。
- **档案及项目权威**。档案以申请周期组织客户服务费、签证收费、学校录取/入学与佣金，学生可以有多个周期。普通学校服务收费由合同完成事件触发，通常来自双方归档。普通合同手动标记 FullyExecuted 也可能触发，即使最终 PDF 尚未登记，转学手动状态设有专用文件闸门。财务读取同学生同周期的权威 FullyExecuted 合同和生效费率，创建或复用客户付款账户，把规则快照、收费项目和合同关联储存。没有唯一有效合同、费率缺失、转学来源待核实，或同类历史收款正在核对时不会走普通收费成功分支。独立签证收费按快照精确校验签证类别、案件学生、周期及归档状态，写 `revenue_fee_item_visa_links`。转学旧周期已由有效的新转学承接且仅匹配一个开放财务档案时，旧个案收费页面重定向至承接档案。依据 `app.py:11194-11234,29613-29630`，`revenue/operational_integration.py:8-59`，`revenue/operational_orchestrator.py:102-122,182-248,268-367`，`revenue/client_payments.py:63-81,103-187`，`migrations/20260829_032_revenue_commission_v1.sql:90,331`。
- **登记普通实收**。选有未收余额的 AUD 基础服务费，填写方式、收款日、原币到账金额、本次分配 AUD 基础费，可填交易参考，并上传 PDF/PNG/JPG/JPEG 付款凭证，上限 20 MiB。现金与两个澳洲账户为 AUD，微信与支付宝为 CNY。服务按收款日查唯一生效的方式规则并计算 GST。现金、微信、支付宝 GST 为零，AUD 原币到账须等于分配基础费加 GST，CNY 原币实收与 AUD 业务分配分别记账。支持分次收款，累计分配不得超过折扣后基础收费。有历史实收且 GST 分摊未核实时阻止新收款。收费已取消、权威冲突、越档案提交、必填缺失、方式与原币不符、凭证不可用或超收应交付明确失败。依据 `revenue/views.py:127-169`，`revenue/ui_actions.py:584-636`，`revenue/client_payments.py:19-25,208-248,332-377`，`app.py:30515-30547,30590-30640,30877-30885`。
- **保存与回读**。保存 `revenue_documents` 凭证、`revenue_payments` 的 confirmed 客户到账及 `revenue_client_payment_allocations` 的收费分配和费率快照，写原币实收和 AUD 基础费结算两组借贷分录。网页回到档案或收费总表，从正式支付、分配、文档、收据重查，显示原币实收、基础费和 GST，业务状态分待收、部分收款、已收清及历史待核对。收费表和收款表单都用已分配额计算未收余额。提交令牌通过 `revenue_idempotency_receipts` 识别，同键同内容返回结果，同键异内容拒绝，并记录 `revenue_audit_events`。依据 `revenue/client_payments.py:251-285,378-447`，`revenue/read_models.py:768-873,1273-1342`，`revenue/repository.py:75-138`。

### 正式收据、原币退款和账务明细

- **签发正式收据**。已确认且已分配的单笔实收出现收据签发入口，必须有唯一合同或独立签证案件权威和公司名称、ABN；独立签证还需迁移后的签证快照表和实际申请人姓名，590/600 以学生名代填时失败。收据年份取原收款日期年份，编号 `RCT-YYYY-000001`。系统存 PDF、`revenue_receipts` 和合同或签证不可改快照，冻结学生、申请周期、收费及原币收款、基础费、GST、付款方式等。已签发同一笔付款再次提交会读回原记录，既有收据无快照则报错。前端从收款历史展示收据号、原始证据及收据文件。依据 `app.py:30894-30905,31627-31654,31769-31786`，`revenue/views.py:257-300`，`revenue/client_payments.py:449-470,482-510,532-710`，`migrations/20260901_034_revenue_client_payment_receipt.sql:40-74,154-195`，`migrations/20261125_058_visa_receipt_snapshots.sql:2-87`。
- **登记已实际退款**。从原付款明细操作，按原币录入金额、墨尔本实际退款日时、原因和一份凭证。金额为正且不超过可退余额，时间不早于原收款日、不在未来。夏令时跳过时段不收，重复时段须选择正确偏移。原付款必须为已确认且有正式分配的客户实收。旧实退款缺分配明细时冻结入口待核对，AUD 原分配与实付不一致也拒绝。多次部分实退按累计金额比例计算回冲基础费和 GST，按累计四舍五入差额记本次分录。表单不执行对外打款。依据 `revenue/views.py:173-211`，`revenue/ui_actions.py:638-673`，`revenue/client_refunds.py:108-217`，`app.py:30600-30604,30886-30893`。
- **退款后回读**。追加不可静默改删的 `revenue_refunds` paid 记录和原币、AUD 基础费/GST 回冲分录。回到个案原付款锚点，可以核对原币可退余额和每笔退款的实际时间、原因、登记人及凭证。原收款和已签发收据继续保留。账务量按付款/退款各自生效日期与原币分组，显示原币累计收入、实退和净额，同时显示净基础费与净 GST。`revenue_client_cash_movements` 是正式分配到账和退款的并集。退款扣减净收，但未收余额仍按原累计分配算，收清状态不会因实退自动重开。依据 `revenue/client_refunds.py:20-105,199-238`，`revenue/read_models.py:513-534,843-859,1304-1336`，`migrations/20261126_059_client_refunds.sql:14-83`。

### 历史收款核对和历史凭证

- **入口与分权**。从收费档案的历史区域进入 `/revenue/historical-receipts`，按学生查询并选实际发生的原周期。手机只读。Admin 和具模块授权的 Manager、Manager + Student Cases 可保存、确认和补证，取消待核实只允许 Admin。服务端复查用户有效状态和经理的当前授权。全局查询过滤已软删除学生和特定演示记录。历史表缺失时显示尚未初始化。依据 `app.py:27734,29527-29545`，`revenue/access_policy.py:40-82`，`revenue/historical_receipts.py:14-28,70-93`，`revenue/historical_receipt_views.py:12-30,117-180`，`revenue/operational_visibility.py:22-49`。
- **待核实、确认和拒绝条件**。每原周期每类一条核对，仅院校申请服务费、独立学生签证服务费。可以保留待核实金额/日期等字段，须填历史合同情况及 10–2000 字来源。确认要求当前草稿版本、明确勾选、已确认收过款、正的实际金额、原币及匹配的方式、实际日期且不能未来。独立学生签证必须精确关联当前学生和原周期的 500，大学免申请服务费选项要核实教育类别。历史议定金额、原币实际到账与已结算 AUD 单列。AUD 结算不得超过原议定或实收，CNY 保留原币并禁止在此添加 AUD 结算。正式同项收费、有效套餐或权威多合同冲突会拦截确认。取消/重开处理沿原 UID 和版本，已确认只能补附件。依据 `revenue/historical_receipts.py:11-12,118-250,268-298`，`migrations/20261123_053_historical_client_receipts.sql:1-43`。
- **独立账务与附件**。确认写 `revenue_historical_receipts`、一条 allocated=0 的 confirmed `revenue_payments` 历史实收及 `Bank/HistoricalClientFunds` 对应原币分录，必要时创建原周期档案，已关闭周期的新档案也关闭。确认不生成收费项目、发票或系统收据。历史付款凭证和外部服务费收据独立追加至 `revenue_historical_receipt_evidence`，列表分别显示待补、已补及系统收据状态。历史草稿和已确认都能阻断同类收费重算，取消后解除该历史阻挡。历史原币实收没有正式 allocation，所以不会进入上述正式收退视图或普通退款。依据 `revenue/historical_receipts.py:36-59,251-298`，`revenue/historical_receipt_views.py:140-164`，`revenue/ui_actions.py:83-135`，`revenue/operational_orchestrator.py:120-122,268-367`，`migrations/20261126_059_client_refunds.sql:68-83`。

### 签约、Offer 与付款的上下游

- **合同签完产生收费依据**。系统在签署归档完成处发 `contract.completed`，常规路径调用财务挂钩，财务表已初始化、模块状态 active 且事件时间在 cutover 以后才运行。已签但缺费率或权威待核实有例外记录。转学预签而未挂周期先走转学接入，依据后续关联与收费检查。财务账面到账由后续人工登记产生。依据 `app.py:11194-11234`，`revenue/operational_integration.py:8-48`，`revenue/operational_orchestrator.py:102-267`，`student_lifecycle/transfer_intake.py:172-215`。
- **Offer 事实和学校学费**。Offer 收到事件财务侧只投影。选定活跃最终接受记录时建立 `revenue_enrolment_components`，按条件关联 Offer 学费，已有受保护的金额保留。学校实体、有效审批佣金规则不足时建待处理项，转学的常规佣金走零额规则。学生付款凭证链使用学生 `payments`，不进入上述公司服务费账。手工无文件登记可存学生付款记录，常规轮次若已有 active final acceptance，则记 `payment_completed_at` 和历史，先于最终接受的付款不会猜入后续周期。上传进入审核，审核落库带附件。依据 `offer_acceptance.py:249-250,730-731`，`revenue/operational_orchestrator.py:416-485`，`revenue/student_intake_tuition.py:262-274`，`app.py:4946-4947,72622-72663,74776-74850`，`student_lifecycle/fact_binding.py:83-143`。
- **转学绑定和 CoE 门槛**。新版转学以当前接受分支绑定 `case_record_links`，单独确认写 `transfer_payment_confirmations`。后台审批上传可保存并同时确认，而无文件手工登记先建立支付 link。确认 POST 核对学生、付款编号及精确 link，旧版转学保存走其兼容的付款状态更新。新版转学 CoE 要求当前接受分支有已确认的付款 link。更细的分支付款要求、金额核对及挂载/更换/撤下凭证走 `case_payment_requirements`、`case_payment_requirement_proofs`，保留被替代记录。依据 `app.py:59450-59557,72636-72649,74852-74890`，`student_lifecycle/transfer_v2_business_records.py:337-443,446-479`，`transfer_case_service.py:3968-4072,4327-4481,4517-4580`。

### 原型差距与待明确行为

- 当前第 2 批 `second-intake.js:208-213,438-444,633-648` 模拟按最终接受记录登记日期、金额、币种、文件名及单独确认，确认要求文件名。现行源码普通轮次手工保存可推进付款事实，且新版转学单独确认函数检查 current link 和当前最终分支，未见对 `document_id` 的判断。模拟前应确认原型是逐一复刻入口实际结果，还是额外强制证据作为经批准的业务改变。
- 财务总表、收费档案和收据表目前是 `data.js:81-88` 的样例行与 `app.js:147-150,155-156` 的通用演示保存，未覆盖费率和分配校验、实收附件和正式收据快照、原币实退、历史核对与角色分权、正式账务日期汇总。现有原型的「建立收费档案」与「历史发票」样例不能视为正式生产入口，读到的通用客户账务 POST 只公开付款、签发收据和退款，虽然 `RevenueUIActions.issue_client_invoice` 帮助方法仍存在。依据 `app.py:27734`，`revenue/ui_actions.py:689-708`。
- 历史确认服务使用的方式集合含现金 AUD，但历史页面选择项、回读文案缺现金。普通收款服务允许无证据的内部调用，而公开页面 POST 强制证据。原型验收应按入口列出这两处差异。按源码可验证门禁和迁移依赖，实际 active/cutover、角色授权、付款方式配置及迁移安装状态本轮未核实。依据 `revenue/client_payments.py:19-25,368-377`，`revenue/historical_receipts.py:230-234`，`revenue/historical_receipt_views.py:94,142`，`app.py:30877-30880`。

## 4. 佣金预测、申领、直接佣金、一级代理与合同规则

### 入口、授权及三条数据链

- 收入与佣金首页 `/revenue`、工作区 `/revenue/direct-commission`、`/revenue/master-agent`、`/revenue/contracts`，以及档案 `/revenue/cases/<case_uid>` 的直接佣金区。契约、入学、CoE、签证、学费与实际开学属于上游事实。通用佣金走正式计佣明细 → Claim → Invoice，Toorak 专用链走实际开学预测 → 核证 Claim → 学校发票预览，学校／教育局／高教机构合同链走签署合同审计快照 → 学生证据候选 → 机构草稿或特定州结算。学校签署合同 PDF 类型明确从通用学校自动规则查询排除。〔`app.py:27732-27754`、`revenue/views.py:1705-1745`、`revenue/operational_orchestrator.py:815-860`、`revenue/institution_commission_draft.py:829-947`〕
- `Parent` 无 Revenue 权限，`Admin` 有模块入口，其他登录角色需服务器授予 `revenue_commission`。通用直接佣金与一级代理操作按 operator，通用合同审核／激活、学校合同、预测与申领操作要求 `Admin`。通用写路由验证 POST、权限并拒绝移动模式写入，提交有安全令牌。学校正式试点另按管理员 ID 白名单、阶段 `contracts → preview → invoicing → settlement`、机构/主体绑定和环境校验，配置缺失/与实际数据身份不符时关停。隔离旧版开关可返回旧流程，正式演练需明确环境标志。合同 intake、州范围、自助模式、单校专用 Claim 草稿另有开关，不能用总开关替代。〔`revenue/access_policy.py:9-82`、`app.py:2456-2506,27726,30440-30505`、`revenue/school_commission_pilot.py:19-65,114-154`〕

### 通用直接佣金及一级代理

- 最终录取确认建立或复用 `revenue_enrolment_components`，绑定最终确认事实并尝试挂靠已确认 Offer 学费。先按学校/高教 Provider 找有效 `revenue_entity_provider_links`、付款主体、已启用合同及其规则。缺主体、规则或结构化学费，档案返回 `NEEDS_ATTENTION` 并记录异常。学校转学在已具备对应主体和规则时走 `PROJECTED_ZERO/onshore_transfer`，已有明细回读复用。计佣保存规则快照、`revenue_commission_lines/instalments`，按规则的基数、学费调整、比例及期次取值。普通业务事件还受 Revenue 启用和切换日期约束。第一断点应显示缺的主体或规则，避免假造预测。〔`revenue/operational_integration.py:8-94`、`revenue/operational_orchestrator.py:430-519,641-708,815-860`、`revenue/services.py:1664-1812`〕
- 通用直接申领选择明细和期次，提交 Claim 日期、正数分金额及幂等键。服务要求明细所属项目已有确认的实际开学。CoE 与当前替换记录、有效学费和开学经过天数提供给快照触发规则，按各版本配置判定。规则标为必需的文件必须可核实、可读。通用申领拒绝 Toorak 预测。条件不足返回理由、打开 `claim_not_ready`，有效金额不得超过该期 `eligible_cents − claimed_cents`。成功生成 CLM 编号、`revenue_claims` 的 `issued`、`revenue_claim_allocations`，期次 `partial/claimed`，写审核快照、证据链接和借贷账并消除未就绪异常。工作区和档案合并回读。列表「可申领」按期次余额投影，提交时仍可能被实时证据核验拒绝（`revenue/read_models.py:1352,1393`）。开票要求已签发的普通直接 Claim，且分摊只归一个档案，落 `direct_commission_invoice` 和来源 Claim 的发票行，专用学校 Claim 被拦截。到账按照有效佣金明细、主体、金额与流水核对。〔`revenue/views.py:299-332,451-465`、`revenue/ui_actions.py:567-582,845-861`、`revenue/claim_eligibility.py:80-167,183-237`、`revenue/services.py:879-940,1090-1166,1827-1955`、`revenue/read_models.py:1344-1476`〕
- 一级代理工作区先选一级代理/Provider 关系，填对账单编号、可选期间并上传 UTF‑8 CSV（可带 BOM，最大 10 MB、5,000 行，必需列 `gross_commission_cents`）。导入要求对应已启用分成规则，散列去重回读旧记录，按合同分成比例保存原始证据及 gross/share/payable 到单头和明细，payable 为 gross 减 share。导入动作未调用匹配建议服务。源码的 `suggest_statement_matches` 只在服务与测试出现，按 CSV `external_reference` 精确等于佣金明细 UID 才写待审建议，建议金额取应付额与佣金总额较小者。网页只能确认已有建议，写 `revenue_statement_matches`、更新建议和 run、记预计应收，然后可针对匹配行签发专种发票及登记收款。服务按 operator 授权，发票错误文字出现 Admin，不能据文字收紧原型。应把「刚导入、无建议」与「已有建议、可人工确认」做成独立真实结果。〔`revenue/views.py:336-380,438-450`、`revenue/uploads.py:147-171`、`revenue/ui_actions.py:470-498,863-885`、`revenue/services.py:942-1000,2221-2401,2439-2492`、`revenue/read_models.py:1477-1525`、`app.py:30832-30869`〕

### Toorak 和可配置学校的专用预测与 Claim

- 档案 Admin 在桌面选本档案学校项目并预览预计佣金，保存后回到直接佣金区。要求可见、学生和周期一致、有效学校入学项目、有效最终确认及一致 Offer、适用学校，且排除转学。实际开学须有已确认事实、日期已到。付款主体的有效绑定、合同的激活版本、最新规则快照及实际开学日期适用关系须唯一。Toorak 188 走 188 签证合同档、500 走全日制学生档，其他签证须按原件显式确认；查周期/学生的已批签证和相应计佣学费档。规则指定首年（默认）、首半年或全程学费。要求同项目、有效、官方或人工确认且带证据的正数 AUD 学费。可配置规则由学费类别与可选签证档唯一命中。按条款比例和含 GST／另加／不加 GST 计算。预览哈希覆盖合同、规则、签证、学费、开学及金额。保存时重查哈希并防已有明细，写快照与单期 `forecast`（可申领/已申领为零），依入学项目做幂等；可再次回读预测。〔`app.py:30440-30472`、`revenue/toorak_forecast.py:28-125,127-227`、`revenue/operational_facts.py:192`〕
- 档案 `/toorak-claim/{evidence,preview,issue,invoice}` 按 invoicing 权限，复核代理招募、代理递交且署名、学校注册和学校实收课程费证据。可配置学校按本校规则核对，有注册要求才选注册凭证，执行条款开学等待天数。正式证据 PDF 要验证档案、学生、主体、用途、环境和存档完整性。正式 Claim 须关联正式签署合同且确认 0／7／15／30 天期限。再次校验预测摘要和证据摘要，要求唯一未申领的期次。成功保存 `SCLM`（旧隔离路径 `TCLM`）、分摊、资格快照／证据链接，明细和期次转 `claimed`。签发 Claim 后档案回读，发票作为独立动作。〔`app.py:30389-30438`、`revenue/toorak_claims.py:25-55,93-183,185-270,316-385`、`revenue/workbench.py:67-178`〕
- `/revenue/school-commission-candidates` 先按学校查看当前学生、历史学生和历史 Claim。勾选 1–100 个不同项目，拒绝跨校、已申领、多明细、过时预测、证据缺失/重复/不可验证、等待未满或零金额。预览生成批次和逐行摘要，人工核对后提交时重新计算，提示变化学生。获准生成时，补建缺的预测并在同一受控事务逐个签发 Claim，再给组合开票预览；非生成权限的分支回显核对结果。特定正式草稿要求已发布模板及批准财务资料，且对应释放路径要求选本张 GST 后重审。一个学生失败可阻断整批。单案「其他签证已人工确认」在批量列表重新预览时未传该标志，需要在原型保持真实差异或交业务确认。〔`app.py:29794-29883`、`revenue/school_claim_candidates.py:21-93,95-181`、`revenue/read_models.py:2329-2440`〕

### 学校、州教育局与高教佣金合同

- `/revenue/contracts` 为既有合同工作区／已确认学校佣金入口，上传页 `/revenue/contracts/upload-school` 选择学校（含旧校续约）、州教育局或高教 Provider，归档签署 PDF、哈希及草稿快照。学校专用规则流程有已审核条款、样本学费预览/摘要后激活，将合同组、版本、规则、快照和付款主体关联固定。按可适用入口分流 Toorak 固定档、学校可配置档和通用机构合同，通用合同的手填建议/审核/激活入口拒绝学校专用文件。通用合同上传接受 PDF/DOCX，启用的是 `UnavailableContractSuggestionProvider`，支持手填证据和 Admin 审核，不能设计成自动从任意 PDF 得出可用条款。学校路径有文本提取及条件式 OCR，保存页码、条款和原文，人工确认合同区间、费率、GST、周期、申领条件及适用付款期限。未知/多个不能解释的费率保留待审核。未确认错传通过审计事件移出待确认清单，已确认禁止删除。学校或 Provider 确认后可进入开票资料，再返回已确认合同。〔`app.py:29046-29070,31017-31085,31127-31137,31332-31378`、`revenue/ui_actions.py:138-166,500-565`、`revenue/ai.py:42-48`、`revenue/school_contracts.py:182-283,397-460,530-589,641-671,700-869`、`revenue/school_contract_review.py:55-154`、`revenue/institution_commission_draft.py:448-530`〕
- 编辑需当前修订号，保留上一版。机构版通过 `institution_commission_terms_confirmed` 和 `institution_commission_evidence_confirmed` 的审计数据回读修订、来源及证据。机构版只有条件文本变化才使既有申领证据修订失效，费率等变化触发草稿重新预览；已签发仍回读原发票及条款的关联。正式学校规则版通过新规则和旧版本 UID 追溯。州续约生效日必须晚于上一版，编辑不能越过其他版本的生效顺序。学校分类按 `sector_key` 优先及 `school_type` 回退、州标准化。纳入范围的公校归所属州教育局，私校归本校，分类缺失显示阻断；HE 候选要本 Provider 当前申请、有效项目、已接受 Offer 和 Direct 渠道，经主代理递交的拒绝。学校合同可查看人数、分类明细、州别学校分组与历史。〔`revenue/commission_terms_editor.py:16-47`、`revenue/school_rule_revision.py:27-69`、`revenue/state_school_commission.py:34-71`、`revenue/institution_commission_draft.py:245-365,537-578,595-632,674-710,737-747,829-886`、`revenue/school_commission_overview.py:24-159`、`revenue/school_contract_pages.py:455-650`〕
- 机构候选按合同期限与正式开学、学生资料、周期匹配和可验证的 AUD 学费取唯一事实，先减已确认减免，执行统一或境内/境外 × 全日/短期课程档及 GST。已有 Claim 或适用的机构草稿会阻断重复，已签发记录回查历史。NSW 专用流程先校对 Schedule（基础和 IEC 两档、生效/到期、GST、原文、付款期可空）再明确启用，绑定条款修订。人工核对基础学费周期及 IEC 是否已开始并衔接 NSW 公立中学，IEC 最多两学期和 20 周，在有效期内且已开学，按有凭证的限额内实付金额单列估算。NSW 端点仅允许核对/估算并阻断发票。VIC 要 500 签证、录取与开学、仍就读、开学满四周、实付学费或符合情况的英语奖励；单独使用教育局 RCTI 流，不足 12 个月的基础佣金转人工按比例复核，英语奖励不适用。ACT 则先初始发票，人工确认逐项金额、差异和证据后才最终发票，期限为收最终发票当天且最迟实际开学后 12 个月。〔`revenue/institution_commission_draft.py:58-134,245-318,749-815,819-1009`、`revenue/vic_rcti.py:72-90`、`revenue/act_invoice.py:15-105,120-207`、`app.py:31069-31093`〕

### K–12 年度、语言课程及历史去重

- 学校/州合同的首年、首半年或逐年规则可按年度核对。匹配有效在读校、年份、年级、已确认开学、合同/续约、证据及获准计佣的学费比例（半年最高一半）。适用多份合同时须人工选择。学校/州的简单单费率、同年已开学且在读与学费可独立互证才允许自动形成年度核对，ACT、州专用付款模式、注册必需或复杂条件仍人工处理。学费来源按年级、年度和已审来源确定，冲突/缺失阻断。往年须人工明示外部未申领；已申领、已收款、已保留草稿/发票或内部 Claim 跳过。分期条件按已审核的「12个月分2次给/支付佣金」识别，期 2 晚于期 1、同开学证据/档位/年级、份额合计不超 100%，使用有凭证的可申领日并按累计差额消除舍入。旧年度整笔单据及已签发期限制重做，期 2 对首期学费、比例及费率变化报差额复核。〔`revenue/k12_annual.py:22-123,187-271,274-384`、`revenue/k12_automatic.py:26-123`、`revenue/k12_tuition.py:25-65`〕
- 学生 Offer/CoE 确认的主课和独立语言课程有不同项目、学费、学校/州归属及文件证据；语言课程按确认当前 CoE、学生/周期/课程归属并记录课程证据及全程 `language_tuition`，随后以原合同独立确认的语言费率和条款版本计佣。公立语言归相应州，私立语言归对应学校；分类不全阻断。有效学期要求开学已发生、合同适用且无新版本覆盖，已留草稿或 Claim 的不再计算。如果主课既有 NSW IEC 学费或 VIC 英语奖励凭证已计入同档案估算，独立语言候选被阻断等待人工复核，避免双计。旧 CoE/不同学生/课程或证明被替换时需重新核对，不能以主课 CoE 自动替代语言证据。〔`revenue/school_courses.py:94-230,292-457,480-515`、`revenue/course_commissions.py:12-84,87-136,139-197`、`revenue/institution_commission_draft.py:533-535,772-798,829-970`〕

实际试点开关、生产启用州名单、付款主体完整度和真实学生历史留作独立验收。在原型场景中至少验证「预测成功且不可被通用 Claim 消费」「到日/证据/重复/审批冲突」「一级代理刚导入无建议」「NSW 不可生成发票」「VIC 英语与独立语言防双计」「K–12 当年自动、往年外部已申领、首期变更阻断二期」及保存后回读。

## 5. 机构发票、机构实收和对账

### 学校开票工作台与模板

| 操作与生产入口 | 权限、条件、校验 | 保存、回读及联动 |
| --- | --- | --- |
| 学校及付款主体、开票资料。`/revenue/school-commission-invoices?school_id=…`、`/account`。合同下也能进入学校、教育局或 Provider 开票资料。 | 桌面。预览阶段查范围，编辑或保存须达到 invoicing。有效学校和活动付款主体的当前关系应唯一。账单名称、地址（可拆字段）、邮箱必填，电话可选。邮件核验及启用按收件、抄送、密送和环境规则判定。提交带 billing 与 mail 两个版本。 | 保存开票资料和邮箱设置审计，按实体与环境回读。发票 PDF 的 Bill To 取实际付款主体开票资料。地址或邮箱修改通过事件保留历史。依据 `app.py:29424,29973`、`revenue/school_invoice_workspace.py:11,80`、`revenue/invoice_billing_details.py:16,48,107`、`revenue/school_invoice_mail.py:40`。 |
| 产品／服务、手工明细。`/revenue/school-commission-invoices/services`、`/edit`、`/preview`。 | 服务目录由授权管理员在 invoicing 阶段编辑。手工明细最多 20 行，项目 100 字、说明 300 字，学生可选且须属本校。数量整数 1–1000，单价大于零、最多两位小数，GST 从 taxable/no_gst 选择。付款期限可选 0、7、15、30 天。手工行须保留来源。 | 服务目录更新回读最新项目，手工行预览计算各行 net/GST/gross。签发时正式明细保存为手工来源或佣金申领来源，手工录入本身不生成学生申领。依据 `app.py:30024,30198,30252`、`revenue/school_invoice_services.py:12,24`、`revenue/school_invoice_manual.py:43,60`、`revenue/toorak_claims.py:566`。 |
| 学校佣金申领开票。`/revenue/school-commission-invoices`、`/preview`、`/pdf`、`/issue`。 | 桌面试点权限。仅可选同一付款主体、符合规则且尚未开票的申领。PDF 草稿与正式签发分开。签发重新构建明细、金额、模板和财务资料以比对 digest。纯手工草稿还需有效草稿 token。要求同时发邮件时，必须已核对并启用收件资料，且发信已开放。 | 预览可查看、下载草稿；签发时生成正式编号、归档 PDF 与校验值，写 `revenue_invoices`、`revenue_invoice_lines`、正式账簿和审计，关联已选申领。按 invoice UID 回详情，从同一发票查看原版、逐行收款、发信历史。重复请求用命令键防重。依据 `app.py:30046–30344`、`revenue/toorak_claims.py:387,468,496,528,566,637`、迁移 `032:630–737`。 |
| 已确认合同的学校／高教／教育局发票。`/revenue/institution-commission-drafts/{uid}?invoice={draft}`。 | 带合同接入权限、草稿目标和环境约束，签发须达到正式阶段或授权演练。选择候选时核对 selection revision；草稿 GST 调整按对应合同与草稿版本允许的操作。签发重新检查条款版本、当前候选和凭证、付款主体、开票资料、模板、财务资料和日期。已确认 VIC RCTI 或 NSW 专用条款禁止这条签发链。 | 草稿保存时保留条款、选中构成、金额与版本。正式签发生成 `COM` 编号、加密 PDF、正式发票及行、平衡账簿。机构发票靠签发事件关联目标、草稿、条款、模板与财务版本，教育局还有 `revenue_authority_invoices` 关系。历史由同一合同／付款主体及发票 UID 读回。依据 `app.py:31010,31057,31177,31216–31375`、`revenue/institution_commission_draft.py:595,686,712,972`、`revenue/authority_formal.py:97,159,193,451`、`revenue/institution_invoice.py:76,84`、迁移 `044`。 |
| ACT 两阶段发票。机构草稿的 `authority-formal-act-initial`、`authority-formal-act-confirm` 与最终 `issue`。 | 仅 ACT，核对并先登记初始发票。需逐行录入教育局核定含税金额、书面参考、同意声明，变动行必填原因。重新校验初稿与条款摘要。 | 初始 PDF 单独归档及编号。核定事件保留初始／核定数额、原因、初始 PDF 哈希和确认版本。最终签发引用同一核定版本。依据 `app.py:31221–31256`、`revenue/act_invoice.py:120,142,197`、`revenue/authority_formal.py:377–426`。 |
| 发票模板。`/revenue/commission-invoice-templates`；`save/rename/publish/rollback/profile/preview`。学校开票资料可选版本。 | 编辑需要 Admin；专用模式还受付款主体、阶段、试点和模拟／正式范围限制。可另有 Toorak 预览及州付款主体入口。验证布局 JSON、字段、位置和 Logo，正式财务资料必须勾选核准。发布和回退比对当前发布版本，回退只接受曾发布版本。学校级选版按模板库及选版 revision 校验。 | 版式及财务配置存 `revenue_rule_snapshots`，发布、选版、重命名和回退以 `revenue_audit_events` 读回。样张和发票预览与原版分开。签发保存当时模板／财务版本及 PDF。发票详情应提供签发时的原版。依据 `app.py:29675–29788`、`revenue/invoice_templates.py:119,138,204,254,270,340,443,473,488,513,531`、`revenue/authority_formal.py:193`。 |

### 收件、邮件、银行入账与核销

| 操作与生产入口 | 权限、条件、校验 | 保存、回读及联动 |
| --- | --- | --- |
| 投递与催款。`/revenue/school-commission-invoices/{mail-settings,mail-retry,mail-history,reminder,reminder-send,reminder-retry,reminder-sent}`，机构草稿也有正式原件投递与催款。 | 邮件设置、原件发送和催款各有阶段及配置门禁。需校验收件人、审批与主体范围。直发时核对原件 PDF、当前邮件摘要、发送确认和尝试次数；催款针对有未收余额并符合逾期和收件条件的发票。另有人工确认已发路径。 | 写队列及送信尝试审计，worker 分开处理。详情显示待发送、发送成功或失败等实际投递状态，可查历史和受控重试。发送状态作为邮件事实读取，学校已收件由独立凭证确认。依据 `app.py:29885,30046–30154,31137,31253`、`revenue/school_invoice_release.py:43`、`revenue/school_invoice_mail.py:119,169,213,245,305,355,389,438,783`、`revenue/school_invoice_reminders.py:14,25,53`。 |
| 确认学校收到有效发票。发票工作台或 Case 的 `toorak-settlement/delivery`，机构草稿的 `authority-formal-delivery`。 | Admin、桌面、授权主体和 settlement。PDF 凭证必需。收件日不得早于签发日，期限须符合已签发发票所引用的合同。到期日取具体分支规则，部分合同按收件日，常规草稿按发票日，ACT 使用最终单据条件。 | 写收件证据和审计；按发票 UID 回读收件日、凭证和期限，计算未收与逾期。依据 `app.py:30346,31274`、`revenue/toorak_settlement.py:52,234`、`revenue/authority_formal.py:92,419`、`revenue/institution_invoice.py:42`。 |
| 学校／教育局到账与分配。发票工作台或 Case 的 `…/payment`，机构草稿的 `authority-formal-payment`。 | 同一授权、环境、付款主体和发票。已确认收件，到账日不早于收件，正数 AUD、银行流水参考、PDF；多行须逐行分配，分配合计等于本次到账，各行及全票均不能超收。同一主体相同流水不能再用于其他命令。 | 写机构 `revenue_payments`、发票行 `revenue_payment_allocations`、银行证据和账簿。详情按同一 UID 查看每批金额、流水、分配和余额。可由未收 → 部分 → 收清待核销。依据 `app.py:30346,31277`、`revenue/toorak_settlement.py:35,52,261`、`revenue/authority_formal.py:479`。 |
| 核销。上述对应 `…/reconcile`、`authority-formal-reconcile`。 | 显式确认已核对发票与流水。必须有收件、有效到账和所有行清零，校验机构、方向、AUD、凭证类别、分配完整性及关联申领状态。 | 写已确认 `revenue_reconciliation_runs`，逐分配写 `revenue_reconciliation_suggestions`（确认态），有申领行的对应推进至核销态。详情显示核销号、操作者和时间。演练版 AuthoritySettlement 另行以草稿记录模拟支付和核对。依据 `revenue/toorak_settlement.py:217,339`、`revenue/authority_settlement.py:18,58,95`。 |
| 对账与异常。`/revenue/reconciliation`。 | Revenue 模块授权。筛选已确认未分配付款、一级代理汇款、待审匹配、已完成 run、争议和开放异常。合计和列表基于各自来源。 | 汇总读模型本身没有任意勾选强制完成的统一写操作。处理回来源工作流。通用 completed 查询排除学校正式及 Toorak 测试 PDF 对应的 run，应从专用发票详情回查。依据 `app.py:27752,28925`、`revenue/read_models.py:592,1040,1635`。 |

附件读取经 `/revenue/documents/{uid}/{view|preview|download}`。历史、退款及正式学校文件进一步校验业务可见性、类型和机构范围。RCTI 原件走本单专用入口。正式发票文件读取包含摘要与大小校验，存储不可用走单独失败反馈。依据 `app.py:31627,31769`、`revenue/data_invoice_storage.py:60,77,193`。

### 维州 RCTI 专用对账

- **入口与权限**。`/revenue/vic-rcti/{contract_uid}[/{uid}]`。桌面、允许的 Admin、已确认 VIC RCTI 条款及 schema。教育局出具 RCTI，CRM 接收后校核。依据 `app.py:31458`、`revenue/vic_rcti_reconciliation.py:29,160`。
- **原件、明细和匹配**。单批 PDF、CSV 各最多 20 份，CSV ≤1 MiB。匹配已确认出具方、单号、文件摘要；支持附加学生明细、手工匹配与带历史的重发 PDF。学生行按组件和期间防重。确认须对比摘要一致、明确已核对，含学生明细时须全部匹配且各项合计与原件一致；仅总额必须单独确认，差异或无可比预计额需理由。差额可保留解释或核定结果，重发保留旧 PDF 和 CSV。依据 `app.py:31471–31610`、`revenue/vic_rcti_reconciliation.py:94,126,220,240,270,305,346,456,488`。
- **到账与财务回读**。录真实到账日、正数金额、确认和提交键，收据可选 PDF/PNG/JPEG。代码允许先记录到账后核对 RCTI，确认时才应用可抵应收部分到平衡账簿；先确认后到账也以剩余余额限制账簿抵入。留存总额、学生详情是否确认、银行实收、差额处理、原件历次版本及凭证。底表为 `revenue_vic_rcti`、`revenue_vic_rcti_student`、`revenue_vic_rcti_bank`；文件由 `revenue_documents` 关联校验。依据 `revenue/vic_rcti_reconciliation.py:180,488,544,554`、迁移 `045`。

## 6. 家长合同中心及合同模板管理

源码基线为 `/Volumes/Data/AAIE_CRM/main` 的 `e180a903c645231431c1ee10259a59757910e80f`。所引业务源码未见未提交改动，工作区有测试差异和未跟踪文件。以下为源码核对，旧分支 SQL 另用空白内存数据库复现。正式开关、数据、附件、微信、签章和生产访问均未实测。源码路径均相对于生产源码根目录，原型差距另用原型路径标注。

### 家长合同中心与学生合同

| 操作 | 生产入口、权限、保存与回读 |
| --- | --- |
| 进入、查询、回查 | 后台合同中心 `/contracts` 有新建、列表、已完成，移动端工作台另有未签署入口。后台需 `contracts.manage` 加 `contract_management_center` 模块（通配权限直通），学生合同使用独立的 `student_contracts` 模块。同时核对能力与模块；例如 Finance 预设有中心模块，但默认能力没有 contracts.manage。衍生角色可随能力继承。中心按更新时间取最近 200 条，排除 `Deleted`，可按合同编号、家长、学生编号或姓名搜索；已完成按 `FullyExecuted`，未签署按 `Draft/Sent` 且无签署、删除、作废时间。转学合同中心行另按专属权限过滤。列表提供学生回跳、日期、费用、签名归档状态、原文件动作。证据 `database.py:2424,2428,2581,2596`、`ui.py:130`、`contract_access_policy.py:28,35`、`app.py:75006,75262,75313`、`mobile/home/data.py:89`、`mobile/adapters/filters.py:13`。 |
| 新建与历史独立合同 | `/contracts?view=new` 提前返回现有学生选择器，增加 `students.view` 与 `student_contracts` 校验。POST 仅接受现有学生交接，交接校验一次性学生选择凭据、有记录时需确认继续，之后进入 `/students/{id}?tab=contracts`，直接 POST 独立创建返回 400。既存独立合同仍可回查，未关联、有完整原表资料且适用留学合同者可「转成新学生」。该动作创建学生，NAS 未就绪时提示学生已创建，已找到的合同文件复制到 Forms 并登记，更新合同归属和路径，审计记录旧状态与复制结果。证据 `app.py:4777,75006,75105,75182,75205,75384,77523`、`contract_student_selector.py:155`。 |
| 生成草稿与发签 | 学生合同页 POST `/students/{id}/contracts/study-abroad/generate`。检查能力、学生存在、转学上下文和适用业务；Higher Education 不允许在此生成。领域类型有新留学生、转学、本地学生申请。检查日期、学生与签署人必要资料、付款方式等，按分支绑定父／母或手填签署人、选项、条款、定价和退款。发布版由服务端模板定价，金额/GST 调整按权限与理由校验。发布版以请求身份与内容指纹处理重试，持久化学生文档、合同快照、模板版本及审计，重新读取已生成记录。随后单独尝试生成链接并展示可复制地址，失败保留合同并提示重试。证据 `app.py:6140,6205,6280,6336,77582,77612`、`contract_domain.py:16,270`、`contract_generation_authority.py:262,341,347,464`、`contract_generation_cutover.py:228,245,261`。 |
| 修订、恢复标准与历史 | 中心在 `Draft/Active/Sent` 提供正文修改助手，学生页另有只接收 `Draft` 的 edit-regenerate。已签合同不能按界面当草稿修改。旧版修改助手记录修订原因、章节和改前改后内容，生成新版本、更新当前文件，旧签署链接失效且清理签署源缓存，员工再生成新链接。发布版草稿走冻结快照重绑，以限定字段修订；生成权威与首次模板版本仍随合同回读。学生档案读取版本和关联文件。证据 `app.py:6753,7082,7384,7410,7419,7547,71707,75397,75681,75712,77773`、`contract_generation_authority.py:758`、`contract_generation_cutover.py:354`。 |
| 链接动作 | 生成、复制、撤销、重发主要在学生合同页，后端按合同与学生同时定位，转学另查资格。生成前检查合同与源 PDF，转学再校验收费内容。有效链接普通生成会复用，重发会把旧活动链接改为 `superseded`。新链接默认七日，建立后适用草稿进入 `Sent`。撤销写链接状态和审计，撤销处理器没有把合同改为 `Revoked`。公开访问过期会记链接过期和事件。证据 `app.py:71869,76035,76055,76086,76190,76284`。 |
| 手工上传、签章、状态 | 中心与学生页均可上传家长签署 PDF，需有效记录及相应入口权限，转学另校验文件内容和收费。一般上传走文件后缀检查、写版本文件及学生 Forms 记录，更新到 `ParentSigned` 并记审计。再由员工用有效家长签署 PDF 与 AAIE 签名、公章执行自动签章或手动选页、定位签名/公章/日期，保存最终 PDF、定位数据及签章审计，更新 `FullyExecuted`。另有手动状态更新，会写签署/执行时间与审计。普通合同手动标为 `FullyExecuted` 会触发完成事实，后续费项条件成立即可产应收，完成事实服务未检查最终 PDF（`app.py:77217`、`revenue/operational_facts.py:167`、`revenue/operational_orchestrator.py:102`）。转学状态的文件闸门要独立表现。证据 `app.py:5671,5681,77139,77196,77328,77452,77929,78323,78423,85801`、`business_changes/contract_manual_uploads.py:10`、`business_changes/contract_final_commands.py:11`。 |
| 下载、作废与保留 | 中心可下载有效草稿 Word、家长签署 PDF、双方最终 PDF，缺记录、缺文件或路径越过该学生/独立合同目录时失败；家长签名图片单独鉴权。删除动作根据状态、签署时间、文件指针及签名表判断是否已签，未签软删为 `Deleted`，已签作废为 `Voided`，写操作人和原因，撤销合同链接，已签文件文档标作废并保留文件与证据。列表显示作废原因，普通列表隐藏软删。证据 `app.py:75430,75785,75865,75947,85470,85734`。 |

`contracts` 主记录持有学生、快照、三类文件路径、状态与时间、作废/删除和替代信息。合同业务版本是 `contract_versions`、`contract_sections`、`contract_revision_requests`、`contract_revision_changes`；签署是 `contract_signing_links`、`contract_signing_logs`、`contract_signatures`；手工位置在 `contract_manual_placements`。合同和模板的版本编号各自独立。证据 `database.py:2019,2039,2047,2059,2065,2075,2082,2092,2108`。

### 家长公开端与合同完成

1. 家长使用 `/contract-sign/{token}`，签署、微信验证、最终 PDF 各有专用路径。生产必须使用配置完整的微信 OAuth，未配置给出 503，手填识别码 POST 只适用于非生产且 OAuth 未启用环境。OAuth 首次有效身份绑定链接，再访问校验相同 OpenID 和会话；不匹配为 403。不存在、撤销、失效、合同作废和过期进入各自的失败分支，打开、拒绝与验证写访问记录。证据 `app.py:28142,76175,76190,76251,76621,76653,76682,76804,79888`。
2. POST 签名必须通过有效链接、身份和声明校验，签名图像无效时拒绝，同一链接已有签名不得再次提交。先保存签名、声明、签署时间、设备/IP 与微信证据，合同进入 `ParentSigned`；随后生成家长签署合同、签署确认页和双方最终合同。同步分支随签署保存消费链接，旧分支在归档成功后或异常处理时标记已签；签名记录先成立，两者都阻止再次提交。归档异常回传「签署已提交」202，保留签名与失败记录，员工可从中心重新归档。成功回读签名 `archived`、合同 `FullyExecuted` 及三类文档，写签章和工作流事件。证据 `app.py:76354,76424,76491,76940,76994,77076,77100`、`business_changes/parent_contract_signing.py:28`、`business_changes/contract_archives.py:100,159`。
3. 同一已签链接可由同一身份重开看归档结果，即使已超出最初签署时效；合同失效或链接已撤仍拒绝。最终版须已归档且文件可读。完成页可给跨浏览器的五分钟下载授权，仅下载适用，明确的错误身份会话不能由下载授权覆盖；授权失败可刷新获取，无需重新签名。证据 `app.py:76190,76337,76741,76763,76829`、`contract_download_grants.py:35,41`。

### 与第 1、2 批的联动

- **首次申请。** 一般合同只在唯一活动的 `initial` K–12 周期、同学生且已提交尚有效的 `ordinary_new_application` 家长表单、适用合同类型时自动绑定；无匹配或多活动周期时不能拿别轮记录补本轮。阶段汇总根据本轮合同、有效链接、签署时间与实际电子签名判定。电子签存在且最近签名归档未完成时等待 AAIE；历史手工路径可凭合同状态／时间形成完成事实。已有下游事实及高教/无需合同时还按 resolver 顺序判定。在线签署与手工记录影响合同待签提醒；签署通知与重复归档按事件规则处理。证据 `contract_generation_cutover.py:198,215`、`workflow_facts.py:231,263,276`、`workflow_resolver.py:251`、`app.py:11194,11405,11419,76473`、`reminder_center.py:11`、`notification_adapter.py:93`。
- **转学。** 管理权按源码精确限 Admin、Manager、Manager + Student Cases，仍需学生合同能力。创建走独立来源核验和冻结费用，来源冲突或多待创建草稿先停止；已核验的新转学来源重复时提示已有合同。转学加载相应发布模板走专用生成，不随普通合同的 legacy 选择回退。下一步使用显式 `source_contract_id`，匹配同学生、转学类型及确切周期，办理前允许尚未绑定的契约，完成要求 `FullyExecuted` 和最终 PDF 路径；文件读取与收费校验还由相应服务负责。证据 `app.py:5594,5646,77639,85338,85381`、`student_lifecycle/transfer_contract_authority.py:16,40`、`student_lifecycle/transfer_contract_gate.py:61,109,133`、`student_lifecycle/transfer_v2_service.py:309`。
- **升学。** 先辨别 K–12 升学与 Higher Education。K–12 由 Case 的显式 `source_contract_id` 指向同学生且未删除作废的 `LocalStudentApplicationContract`，`ParentSigned` 等待 AAIE，`FullyExecuted` 才放行对应操作。高教无需合同，提供来源合同反而拒绝。实际走 Case 服务的归属、重绑定冲突和推进校验。证据 `student_lifecycle/progression_contract_gate.py:69,88,139,157`、`progression_case_service.py:453,502`、`workflow_facts.py:309`、`workflow_resolver.py:161`。

### 模板版本与生成来源

- **旧版 Word 管理。** `/templates` 需 `template_management`；Word 上传、元数据修改、在线编辑保存、替换、启用另需 `contracts.manage`。页面读 `template_records` 的当前版和历史登记，可下载文件。替换生成新的文件版本并更新现有登记指针，启用同类型唯一当前版并存档旧目标文件。在线编辑 Word 段落，也可变更留学合同标准条款、服务范围和退款规则；审计保存变更摘要，遇到缺文件或无变化提示。旧生成函数读启用的 `StudyAbroadContract` Word，模板未启用／文件不存在时可退回内建生成，其余模板变量问题传播错误。证据 `database.py:2003,2010`、`app.py:20944,20951,21246,21277,81625,81981,82021,82110,82149,82174,82208`。
- **结构化编辑。** `/templates/v1` 及类型详情以迁移表与模板导入为前置，比较、历史、工作区按模板身份和版本回读。后台模块浏览权限为第一层；编辑可来自明确授权或模块 create+edit 能力；发布另查 `can_publish`，Admin 管理人员授权。新草稿、母版布局草稿、历史版再开草稿，允许编辑块、商用条款及服务选项。保存需锁拥有者、有效 token 与当前 revision，锁冲突和过期 revision 分别 409；可用系统虚构数据或读取学生快照模拟输出。发布复核可见内容、模拟产物和快照的版本/来源绑定，门禁失败 422；`apply` 要编辑与发布两种权限并执行模拟再发布。新版本 `Published` 且不可改，前版 `Historical`，祖先草稿可入 `Superseded`；历史重新应用经复制、验证和发布。记录版本、块、服务、模拟、验证、编辑锁、授权与审计。证据 `app.py:81728,81772,81807,81872,81895,81922,81945`、`contract_template_editor.py:2437,2595,2640,2673,2845,3188,3664,3779,3844,3926`、`migrations/20260818_025_contract_template_editor_v1.sql:3`、`migrations/20260824_029_contract_template_superseded_status.sql:14`。
- **两个配置分支。** 普通合同 `contract_generation_authority` 接受 `legacy_v6`（源码默认）或 `published_v2`，非法值报错。普通合同发布版取当前发布包并冻结快照、条款和数据；后续中途修改不应替换成新发布版。模板管理界面已有发布按钮，当前运行的普通合同是否读其发布包仍取决于开关和可用版本。另有 `business_change_sync_v1`，开启并满足迁移时，细化发签、电子签及归档、手工上传／签章、状态编辑的事务、幂等和更新冲突处理。微信开关依赖 OAuth 配置。证据 `app.py:6168,41615,76073,76955,77154,77227,77643`、`business_changes/runtime.py:4`、`contract_generation_authority.py:262,758`。

### 差异及需确认事项

1. 旧版普通合同在产出 Word 后登记 `student_documents` 时，源字符串未插值，原样提交空白内存 SQLite 返回 `OperationalError: unrecognized token: "{"`。仅替换周期子查询占位再执行，返回 `OperationalError: 13 values for 12 columns`。列清单缺 `application_cycle_id`，原参数也缺周期子查询需要的学生和类型。若实际配置运行此分支，可能先留生成文件、后阻断合同插入与发签。发布版走独立持久化。本轮按相应分支呈现，运行启用状态待另核。证据 `app.py:77693,77706,77710,77719`、`contract_generation_cutover.py:198,228`。
2. 中心标题「独立制作合同」、旧独立表单和现有学生选择器并存，路由实际只允许现有学生新建。旧独立记录可转换，但 NAS 未就绪时学生已创建，本轮原型计划应展示中断反馈。已作废记录保留后台历史下载线，家长端阻断，中心一般状态更新不会走专用的文件作废、链接撤销逻辑。是否保留原来的手动状态动作、及如何防止状态与证据脱节，需确认。证据 `app.py:75006,75042,75074,75873,76190,77196,77523,85470`。
3. 页面和后端对签署状态的处理有差异。生产仅撤销链接且合同可仍是 `Sent`，第 1 批原型将合同改为 `Revoked`。生产首次申请事实按活动链接、电子签档及记录时间判定，原型用自有阶段标签，不能以合同列表的一列替代。第 2 批已验证原型仍缺来源合同和签章原件的办理路径。证据 `app.py:76305`、`workflow_facts.py:263`；原型 `first-intake.js:222,254`、`docs/second-intake/coverage.md:15`。
4. 中心「编辑并重新生成」按状态出按钮，正文修改助手实际拒绝 Published V2，发布版只能经学生页冻结快照草稿入口。另一个边界是公开链接状态函数拦截 Deleted、Voided、Revoked、Superseded，未把合同 Cancelled 直接列入；原型目前将 Cancelled 视为撤销。宜在评审明确入口及取消的真实处理。证据 `app.py:7419,75397,76190,77773`；原型 `first-intake.js:222`。
5. 现有原型合同中心主要是演示列表和首次申请队列，学生合同卡已有链接、上传、完成和作废演示，第 1 批公开签署已有模拟；模板仅有正文、样例变量替换预览和简化发布。第 3 批需补合同中心列表到**同一合同和周期**的对象回读，员工端签章、失败重试及历史操作，模板权限、锁和并发、模拟产物与发布版本、后续合同所用快照，并让手机保留相同结果。证据（原型）`app.js:74,104,106,139`、`first-intake.js:207,245,273,318`、`student-module.js:809,1574`、`docs/first-intake/coverage.md:17`。

## 7. 待确认的实现口径

建议第 3 批先遵循每条实际生产入口及对应开关的结果。明确已知差异、不可达分支和仅隔离演练路径，避免将异常或补做功能算作一致性通过。

| 确认项 | 源码证据及影响 | 建议在原型中如何表达 |
| --- | --- | --- |
| 录取和转学的付款凭证 | 普通轮次无文件手工保存可推进事实，新转学另行确认检查当前精确付款 link，确认服务未要求 document_id。第 2 批演示要求有文件名。 | 对这几个入口分别复刻并注明差异；如果业务要求一定上传，再单独确认要改变的入口和规则。 |
| 退款后的应收 | 确认实退减少净收，收费项未收仍按原累计分配计算，已收清不会自动变成待收。历史确认 service 支持现金而页面缺此选项。 | 分列原实收、实退、净收和未收。历史核对默认按生产页面选项，内部现金支持列为待复验，不把付款方式选择扩大成新业务。 |
| 普通合同模板和签署状态 | 源码默认 legacy 分支存在可复现 SQL 错误，发布版本是独立生成路径。中心修订按钮与 Published V2 后端边界不同。撤销链接保留合同状态；普通手动状态更新、取消、作废有不同的文件和链接后果。 | 两个生成分支各有结果。默认演示成功主线可选 published_v2，注明是虚构配置。旧分支显示实际错误。拆分链接、签署、归档和合同状态，保留实际手动动作和证据显示。请确认是否要求另设业务硬门禁。 |
| 一级代理与学校开票阶段 | 导入不生成新建议。常规列表「可申领」可能在提交时因证据不足被拒。通用对账完成列表排除学校专用核销。州单据和邮件需不同开关。 | 历史已有建议用夹具单独演练。学校核销回发票详情。演示环境设预览、签发、核销和关闭配置，真实启用范围留待核验。 |
| 档案及模板的范围 | 第 2 批已有业务关联缺口。本轮客户发票无发现公开签发入口，静态样例也有通用添加对账、建立收费案等按钮。 | 保留正式或历史入口，旧演示按钮替换为本节列出的实际操作。模板范围为服务合同和佣金发票，其他模板沿原入口。 |

[页面设计与代表性验收场景](page-design.md)

### 建议追加到 adjustment.md 的内容（待确认）

> 2026-12-09 财务与合同原型源码核对。普通合同 `legacy_v6` 分支的附件登记 SQL 在 `e180a90` 含未插值的周期 SQL 占位，原样在空白内存 SQLite 报语法错误。替换占位后仍有列数和参数问题。实际生产开关和业务影响尚未核实。后续须把旧版和发布版分别在隔离环境验证合同生成、附件保存、发签及回读。

以上为建议文字，待明确确认后才可写入历史纠错文件。

# AAIE CRM · 剩余业务功能清单与分批验收方案

**2026 年 12 月 10 日（墨尔本）**

已按确认范围补齐 A01–A14 的代表性原型分支，原始清单共 59 项，B–F 仍有 45 项留在后续清单。A 部分的原始差距和验收设计保留作前后对照。A 项中外部服务、真实存储和生产运行仍有待验证边界。 [A01–A14 覆盖更新](../student-case-closure/coverage.md) · [浏览器验收](../student-case-closure/browser-acceptance.md)

- **原型** `6873902d3502bc791daa85e57cab725e95196018`。回读已交付的原型与 [40 项整链及专项验收](../integration-acceptance/browser-acceptance.md)。
- **生产源码** `cdac0fa171a32518d044eed76061da2eb7150cf4`。已有 52 个已跟踪测试文件差异，未见已跟踪业务源码差异。生产数据、账号、开关实值和外部通道均未操作。本轮对照模块登记、实际入口、后端规则与旧批验收结论。 [生产模块登记](/Volumes/Data/AAIE_CRM/main/database.py:2565)
- 表中以一个可独立验收的业务动作或一组同门槛的动作计一项；一项可跨多个页面。它是目前找到的剩余业务项，不能换算为系统完成百分比。**未实现**指此分支缺少可完成交互；**存在差异**指已有原型但规则或结果有缺口；**已验证的模拟**指代表性分支已验，外部或持久化还待隔离验收；**已实现待验证**指有实现但缺相应证据；**待核实**指入口可用性或生产开关尚无证据。保护生产环境所需的外部调用继续使用沙箱。

## `6873902` 基线缺口汇总

| 当前状态 | 数量 |
| --- | ---: |
| 未实现，列入候选补齐 | 11 |
| 已有原型，存在业务差异 | 22 |
| 已实现待专项验证 | 8 |
| 主分支已通过模拟，待隔离验证 | 13 |
| 入口、运行权限或状态待核实 | 3 |
| 沿用确认范围，留待另行决定 | 2 |
| **合计** | **59** |

## A · P0 学生案件、材料归属与财务前置

| 编号 | 剩余业务 | 当前状态 | 生产依据 | 补齐和验收 |
| --- | --- | --- | --- | --- |
| A01 | 发起转学 Case、并行申请与空白首次申请接管 | 未实现 | [创建路由](/Volumes/Data/AAIE_CRM/main/app.py:27984) · [创建服务](/Volumes/Data/AAIE_CRM/main/student_lifecycle/transfer_v2_service.py:246) | 有权员工从同一学生建立转学周期；分别验证空白首轮可接管、已有正式事实时拦截、重复提交不建第二轮，原学生号及历史引用可回读。 |
| A02 | 转学来源合同绑定、费用权威与签章 | 未实现 | [来源选择和消费](/Volumes/Data/AAIE_CRM/main/student_lifecycle/transfer_source_authority.py:286) · [可签校验](/Volumes/Data/AAIE_CRM/main/student_lifecycle/transfer_contract_authority.py:43) | 核对报名来源、学生、合同和费用一致；错学生、旧合同、未核证收费及重复消费失败；归档后只推送适用的同轮收费。 |
| A03 | 转学分支状态、Case 专用审核与证据版本 | 存在差异 | [分支与附件路由](/Volumes/Data/AAIE_CRM/main/app.py:28007) · [附件替换及历史](/Volumes/Data/AAIE_CRM/main/app.py:28025) | 从选中分支上传、替换并标旧版本；拒绝无分支的普通上传确认、错分支和越权；原件及曾接受的分支留痕。 |
| A04 | 转学付款要求、金额更正、凭证替换及拆除 | 存在差异 | [付款要求和凭证动作](/Volumes/Data/AAIE_CRM/main/app.py:28028) | 按当前接受的分支生成或选择付款要求；用部分付款、全额、旧凭证解绑与重复确认核对门槛，CoE 只读取满足条件的分支。 |
| A05 | 转学监护、住宿、OSHC、签证安排与证据 | 存在差异 | [安排与证据路由](/Volumes/Data/AAIE_CRM/main/app.py:28034) | 验证沿用、更新、待核对和不适用四种结果；文件替换后仍能看到原安排，完成条件读取当前权威记录。 |
| A06 | 转学暂停、恢复、失败、取消、归档、撤销完成 | 未实现 | [Case 完成和生命周期动作](/Volumes/Data/AAIE_CRM/main/app.py:28041) | 按转换状态逐项检查允许的动作、原因及审计；开放案件、完成后撤销以及归档后复查分别验证。 |
| A07 | 转学负责人、协作人和观察人 | 未实现 | [人员路由](/Volumes/Data/AAIE_CRM/main/app.py:28042) · [分派权限](/Volumes/Data/AAIE_CRM/main/student_case_permissions.py:195) | 权限和去重分别测试；调换负责人后列表、待办及写权限一致，历史操作人保持可查。 |
| A08 | 校内升学建案、激活、停用及源合同绑定 | 未实现 | [创建和激活服务](/Volumes/Data/AAIE_CRM/main/progression_case_service.py:172) · [激活](/Volumes/Data/AAIE_CRM/main/progression_case_service.py:430) · [合同门槛](/Volumes/Data/AAIE_CRM/main/student_lifecycle/progression_contract_gate.py:69) | 按申请权限及来源状态建立新案；测试缺来源、旧轮冲突、完成后重入，旧周期继续可查。 |
| A09 | 升学多目标、分段阶段和必需材料 | 存在差异 | [目标、材料、完成路由](/Volumes/Data/AAIE_CRM/main/app.py:27994) · [完成条件](/Volumes/Data/AAIE_CRM/main/progression_completion_readiness.py:54) | 两个目标各有 Offer、已签附件、CoE 或保单；刻意缺一个目标的事实，完成应被拦截。撤销最终目标后重新核对完成条件。 |
| A10 | 当前学籍更正、待入读转换冲正与历史 | 存在差异 | [学籍路由](/Volumes/Data/AAIE_CRM/main/app.py:28045) · [转换冲正](/Volumes/Data/AAIE_CRM/main/student_lifecycle/enrolment.py:439) · [更正](/Volumes/Data/AAIE_CRM/main/student_lifecycle/enrolment.py:908) | 核对同一时点只有权威当前学籍；到期前拦截，错误转换可按入口保留原因并更正；并存旧轮证据保持独立。 |
| A11 | 终止与重办的下游停用联动 | 已实现待验证 | [终止处理器](/Volumes/Data/AAIE_CRM/main/app.py:55593) · [条件与阶段](/Volumes/Data/AAIE_CRM/main/workflow_facts.py) | 已验普通终止和重开；补测已发家长链接、合同、正在审核的附件及待办。旧轮链接或写请求拒绝，旧财务仍可按权限查。 |
| A12 | 普通上传、压缩包及真实材料归档事务 | 已验证的模拟 | [暂存及复用](/Volumes/Data/AAIE_CRM/main/business_changes/upload_staging.py:15) · [原件预览](/Volumes/Data/AAIE_CRM/main/app.py:72225) | 在测试存储重跑同名不同原件、ZIP 成员、错学生、两次确认、确认中断与取消；核对真正文件内容、存储位置、回执和下载权限。 |
| A13 | 录取分类未决、旧证据修复与申请结果撤回 | 存在差异 | [Offer 分类](/Volumes/Data/AAIE_CRM/main/offer_acceptance.py:353) · [收到与状态事件](/Volumes/Data/AAIE_CRM/main/workflow_offer_events.py:177) · [递交与撤回规则](/Volumes/Data/AAIE_CRM/main/workflow_application_service.py:314) | 以重名学校、分类不明和已有递交结果组验收；不明归属时停在待核对，批准更正后旧录取、付款与 CoE 不被串绑。 |
| A14 | CoE 课程／学费确认与多文件换版 | 存在差异 | [课程确认入口](/Volumes/Data/AAIE_CRM/main/app.py:62298) · [费用依据与权限](/Volumes/Data/AAIE_CRM/main/app.py:28978) | 比较主课、分段及旧 CoE；同号新原件要重新核对，正式课程和确认学费分开记录。验收无资料权限时只能见到允许的关联说明。 |

## B · P0 签证与家长信息采集

| 编号 | 剩余业务 | 当前状态 | 生产依据 | 补齐和验收 |
| --- | --- | --- | --- | --- |
| B01 | 签证专属申请人、案件建立与误建归档 | 存在差异 | [独立签证管理路由](/Volumes/Data/AAIE_CRM/main/app.py:27782) · [归档门槛](/Volumes/Data/AAIE_CRM/main/visa_case_lifecycle.py:20) | 学生、仅办签证申请人、监护人按案分开；同一人重复建立拦截；有正式递交、收费或证据时核对归档限制和历史。 |
| B02 | 500、590 的信息包、答复人、表单任务 | 未实现 | [员工发起及分派](/Volumes/Data/AAIE_CRM/main/app.py:28080) | 分开为学生和监护人生成任务，按申请类型验证默认分派、取消单个任务和已填写状态。上一阶段暂缓，需本次明确确认。 |
| B03 | 签证公开链接、步骤草稿、绑定、退回和重开 | 未实现 | [家长端路由](/Volumes/Data/AAIE_CRM/main/app.py:28269) · [员工退回](/Volumes/Data/AAIE_CRM/main/app.py:67108) | 通过虚构身份验有效、过期、重发、重置绑定、退回重填及提交后只读；申请人看不到监护人专属草稿，员工可回读同一任务。 |
| B04 | 签证材料清单、批量预审、已有原件关联及 ZIP | 未实现 | [材料路由](/Volumes/Data/AAIE_CRM/main/app.py:28062) · [已有文件预检与确认](/Volumes/Data/AAIE_CRM/main/app.py:27791) | 用已有与新文件测试分组、归属、选择、取消和归档；导出按同 Case 与适用材料，校验无权限及重复上传。 |
| B05 | 签证财务与资产证据、人工核对 | 未实现 | [证据路由](/Volumes/Data/AAIE_CRM/main/app.py:28071) · [金额验证与汇总](/Volumes/Data/AAIE_CRM/main/app.py:64283) | 金额、币种、不适用和未知分别测试；资产及流水分项，作废可查；自动建议和人工核对各留状态。 |
| B06 | 正式递交前核对、恢复准备、S56 补件 | 存在差异 | [正式递交](/Volumes/Data/AAIE_CRM/main/app.py:69730) · [结果及 S56 界面](/Volumes/Data/AAIE_CRM/main/visa_result_workspace_ui.py:62) | 区分准备、正式递交、补件通知、补件回复和结果。缺日期或证据的用例按入口校验；补件进入提醒且复核后操作留痕。 |
| B07 | 决定日、下签与拒签证据更正、看板联动 | 存在差异 | [签证证据优先级](/Volumes/Data/AAIE_CRM/main/visa_business_state.py:158) · [下签统计](/Volumes/Data/AAIE_CRM/main/dashboard_visa_metrics.py:32) | 同一案放入旧手工事实、重复和冲突候选，核对哪份有权威；日/周/月按墨尔本及决定日，排除 590，结果与工作台明细一致。 |
| B08 | 签证文件提取、正式结果分类和人工复核 | 存在差异 | [批量确认](/Volumes/Data/AAIE_CRM/main/app.py:70605) · [材料重分类](/Volumes/Data/AAIE_CRM/main/visa_material_reclassification.py:88) | 用合成 PDF 或脱敏且获授权样本；混合支持文档、空解析、低置信及错人，验证可更正、有原件及最终结果保留。 |

## C · P1 财务、机构佣金与合同

| 编号 | 剩余业务 | 当前状态 | 生产依据 | 补齐和验收 |
| --- | --- | --- | --- | --- |
| C01 | 独立签证自动定价、适用 590／600 收据 | 存在差异 | [独立签证费用规则](/Volumes/Data/AAIE_CRM/main/revenue/visa_fee_policy.py) · [前批证据](../third-intake/coverage.md) | 明确批准的收费动作才产生应收，建案不自动收款或计费。区分申请人、学校学费、本公司收款及收据签发。 |
| C02 | 服务费价格权威、更正、错币种、退款与实际分录 | 已验证的模拟 | [实收服务](/Volumes/Data/AAIE_CRM/main/revenue/client_payments.py:208) · [退款服务](/Volumes/Data/AAIE_CRM/main/revenue/client_refunds.py:108) | 隔离库核对 AUD/CNY、GST、分配与退款累计；在双提交流程复查单笔幂等、归属、原收据及账簿原币。 |
| C03 | 历史收款证据下载、重叠与作废权限 | 已实现待验证 | [历史收款服务](/Volumes/Data/AAIE_CRM/main/revenue/historical_receipts.py:46) · [确认与取消](/Volumes/Data/AAIE_CRM/main/revenue/historical_receipts.py:219) | Admin 与受权经理分别下载和确认，取消按权限，旧历史款不得重复套用当前收费，不伪造正式事件。 |
| C04 | 多合同冲突、条款 OCR、有效期及来源比对 | 存在差异 | [实际佣金规则](/Volumes/Data/AAIE_CRM/main/revenue/claim_eligibility.py:80) · [机构条款](../third-intake/module-logic.md) | 同机构两份合同，日期重叠或关键费率缺证据时阻断；人工采纳有来源、版本和当时的适用依据。 |
| C05 | K–12 第二年、分期和历史外部状态 | 已实现待验证 | [年度与分期规则](/Volumes/Data/AAIE_CRM/main/revenue/k12_annual.py:28) | 重跑首年已部分领取、等待期不足、重复期次与往年外部已付，串上实际开票候选和旧记录去重。 |
| C06 | 独立语言／打包语言学费与佣金候选 | 已实现待验证 | [课程与来源证据](/Volumes/Data/AAIE_CRM/main/revenue/course_commissions.py:87) · [候选筛选](/Volumes/Data/AAIE_CRM/main/revenue/course_commissions.py:139) | 并存语言与主课时按适用条款拆分；旧原件或重复候选不能二次开票，发票可追溯具体课程。 |
| C07 | VIC RCTI 多件导入、原件去重及差额处置 | 存在差异 | [PDF/CSV 导入](/Volumes/Data/AAIE_CRM/main/revenue/vic_rcti_reconciliation.py:220) · [差额处置](/Volumes/Data/AAIE_CRM/main/revenue/vic_rcti_reconciliation.py:456) | 重复 PDF、CSV 行误配、重发、待认领、人工差额原因和到账对照；保留初始原件、当前版本与处理日志。 |
| C08 | ACT／NSW／其他机构费率、收件与正式结算 | 已验证的模拟 | [ACT 核定和最终票](/Volumes/Data/AAIE_CRM/main/revenue/act_invoice.py:142) · [州级正式结算](/Volumes/Data/AAIE_CRM/main/revenue/authority_settlement.py:58) | 按州与机构开关验证权威条款、大额差异、证据锁、预览与签发。NSW 无适用正式签发条件时继续阻断；其余主体以实际入口为准。 |
| C09 | 一级代理账单解析与完整拆分核对 | 已验证的模拟 | [财务与一级代理源码索引](../third-intake/module-logic.md#通用直接佣金及一级代理) | 测不合规列、无候选、同号不同学生、多行分配、重导及代理分账；确认为同一代理主体后才能入账。 |
| C10 | 真实发票投递、失败重试与催款 | 已验证的模拟 | [发票与收件](../third-intake/module-logic.md#收件邮件银行入账与核销) · [发信历史和催款](/Volumes/Data/AAIE_CRM/main/app.py:29885) | 只向批准的沙箱收件人验证队列、重试、模板版本、停止重复发信、归档已发原件及超期提醒。 |
| C11 | 旧 Word 模板、完整图文块、并发草稿锁 | 存在差异 | [模板编辑主逻辑](/Volumes/Data/AAIE_CRM/main/contract_template_editor.py:2845) · [生成权威](/Volumes/Data/AAIE_CRM/main/contract_generation_authority.py:846) | 新版草稿两账号争锁、过期后编辑、模拟/发布修订一致、旧合同快照保持；旧 Word 上传/启用只有确认当前环境允许时才演示。 |
| C12 | 历史合同独立导入、真实签章及归档失败恢复 | 存在差异 | [合同与家长端源码](../third-intake/module-logic.md#家长公开端与合同完成) · [人工上传实现](/Volumes/Data/AAIE_CRM/main/business_changes/contract_manual_uploads.py) | 档案未存在、同名学生、归档部分成功、重试与撤销分别验收。PDF 原件、确认页、时间和签署身份可追溯，避免重复生成收费。 |
| C13 | 移动财务工作台的实际入口与能力边界 | 已实现待验证 | [手机财务路由](/Volumes/Data/AAIE_CRM/main/app.py:27753) · [手机处理器](/Volumes/Data/AAIE_CRM/main/app.py:31833) | 手机权限、来源明细及桌面专用动作逐项对照，验证手输深链和回退；避免把响应式桌面页当成同等覆盖。 |

## D · P1 学校方案、目录、高教及运营数据

| 编号 | 剩余业务 | 当前状态 | 生产依据 | 补齐和验收 |
| --- | --- | --- | --- | --- |
| D01 | 学校方案历史快照、正式 PDF／Brochure、学校及年份归属 | 存在差异 | [快照构建](/Volumes/Data/AAIE_CRM/main/app.py:36184) · [报告预览](/Volumes/Data/AAIE_CRM/main/app.py:41850) | 用同一学校先变更费用和排名再回旧报告；对照线上和下载的快照、适用学年和原件来源。收费范围按学校或证据适用层级展示。 |
| D02 | 多查看人、批量分享、可确认权限与确认单归档 | 未实现 | [查看人和确认单路由](/Volumes/Data/AAIE_CRM/main/app.py:27813) · [查看人权限处理](/Volumes/Data/AAIE_CRM/main/app.py:41361) | 两个查看人分别验证仅查看与能确认、单人和批量重发、解绑、过期、撤销。确认单版本和权限各自可读。 |
| D03 | ACT／QLD 等复杂州费表、学校与课程适用条件 | 存在差异 | [州收费表](/Volumes/Data/AAIE_CRM/main/app.py:84079) · [州费表来源选择](/Volumes/Data/AAIE_CRM/main/revenue/k12_authority_fee_sources.py:48) | 不同年级和费用项、押金/语言分项、版本日期与证据范围，发布及撤回后检查同一学校和下游方案。 |
| D04 | 学校地图、半径、大学路径和课程状态的完整联动 | 已实现待验证 | [学校与课程库逻辑](../fourth-intake/module-logic.md#学校管理名单与校区证据) · [高教课程和路径模型](/Volumes/Data/AAIE_CRM/main/higher_education_repository.py:137) | 验证粗略与精确地址、同名或已下架课程、变更和合并，保持旧方案原学校/课程编号。沿用现有校区资料。 |
| D05 | 高教机构审核、代理关系、计划项目与提交 | 存在差异 | [高教生产入口](/Volumes/Data/AAIE_CRM/main/app.py:27829) · [建申请的条件](/Volumes/Data/AAIE_CRM/main/higher_education_repository.py:423) | 未审核名单、新增关系、申请渠道与主代理条件、撤出计划与递交。记录状态从计划项追到同轮正式申请。 |
| D06 | Pathway、Package Segment、分段 CoE、临时分成审批 | 未实现 | [分段与临时分成路由](/Volumes/Data/AAIE_CRM/main/app.py:27840) · [分段 CoE 绑定](/Volumes/Data/AAIE_CRM/main/higher_education_repository.py:664) | 建前置课程+学位组合，分段分别选实际教学机构；权限与同轮录取条件独立，错误段被拒，临时分成批准后才能成为下游来源。 |
| D07 | 学校采集真实解析、字段候选和来源冲突 | 已验证的模拟 | [URL/文件/ABS 采集处理器](/Volumes/Data/AAIE_CRM/main/app.py:43044) | 选合成的表格、PDF、网页响应夹具；验证缺证、旧版、冲突和重复。确认候选、有效发布及保存来源是可区分的结果。 |
| D08 | SignedOffer 映射正式保存、派生表重算与回滚 | 存在差异 | [数据更新各渠道](../fourth-intake/module-logic.md#更新中心学校批次导入与发布) · [生产回滚](/Volumes/Data/AAIE_CRM/main/app.py:15400) | 用两个发布版本和同名映射，在隔离目录验证各自批准、部分成功、晚到重复请求及回滚目标。逐表检查哪些写入由快照恢复，重算是否另有入口。 |
| D09 | 住宿与接机完整对象审核、凭证及待办 | 存在差异 | [住宿接机处理器](/Volumes/Data/AAIE_CRM/main/app.py:63503) · [上传](/Volumes/Data/AAIE_CRM/main/app.py:74952) | 用同一轮次区分住宿、接机与付款，核对联系人、行程、更正、取消和附件状态，验证权限和提醒。 |

## E · P2 内容、协作、权限与运行环境

| 编号 | 剩余业务 | 当前状态 | 生产依据 | 补齐和验收 |
| --- | --- | --- | --- | --- |
| E01 | 家长表单、学校方案、合同、签证的微信实际授权 | 已验证的模拟 | [微信授权与脱敏自检](/Volumes/Data/AAIE_CRM/main/app.py:79958) · [签证家长登录绑定](/Volumes/Data/AAIE_CRM/main/app.py:65802) | 仅获准测试账号，验回调、作用域、链接绑定、重放、过期及跨设备重复提交。四类公开入口分别验证。 |
| E02 | 真实员工登录、会话终止、审计对象及字段 | 已验证的模拟 | [账号与审计逻辑](../fourth-intake/module-logic.md#用户角色与会话) · [权限页入口](/Volumes/Data/AAIE_CRM/main/app.py:82435) | 多账号共用角色，验证本人和全局审计、停用、离开后再进及直接请求；两种停用路径按各自行为，校验当前账号仍有效。 |
| E03 | 其余自动提醒与员工跟进来源 | 存在差异 | [自动提醒引擎](/Volumes/Data/AAIE_CRM/main/app.py:11529) · [提醒动作](/Volumes/Data/AAIE_CRM/main/app.py:55395) | 按规则逐项验生成、归属、到期、延后和自动关闭；重复执行引擎不新建相同通知，保留员工个人提醒与公开来源的边界。 |
| E04 | 真实 NAS、文件多授权根、精确原件预览下载 | 已验证的模拟 | [路径和浏览](/Volumes/Data/AAIE_CRM/main/app.py:78932) · [预览及下载](/Volumes/Data/AAIE_CRM/main/app.py:79158) | 隔离存储挂载下重跑多用户授权根、历史文件、缺失文件与单页预览。浏览授权与原件下载授权分别检查。 |
| E05 | 小红书真实媒体提取、ASR/OCR、人工校准原音 | 已验证的模拟 | [准确复核和媒体](/Volumes/Data/AAIE_CRM/main/app.py:53196) · [入库确认](/Volumes/Data/AAIE_CRM/main/app.py:53567) | 同一媒体成功、须补充和失败回退；人工校准须对应原片段和复核版本。验证原音访问、过期与重提。 |
| E06 | 内容发布任务、样张与指标回读 | 已实现待验证 | [发布计划](/Volumes/Data/AAIE_CRM/main/app.py:54220) · [发布记录](/Volumes/Data/AAIE_CRM/main/app.py:54250) | 保留文案、不同发布记录、平台回执和历史指标；独立记录重复、无回执及失败，不替平台直接发布。 |
| E07 | Drive 真实扫描、同步中断和证据变更 | 已验证的模拟 | [扫描、预览及确认](/Volumes/Data/AAIE_CRM/main/app.py:54403) · [连接授权](/Volumes/Data/AAIE_CRM/main/app.py:83314) | 测试 Drive 授权、权限不足、重扫、两个会话同时确认、源文档版本变化及报告回查。测试文件夹与业务文件隔离。 |
| E08 | Agent Reach 监控、趋势、来源覆盖和限额 | 已实现待验证 | [Agent Reach 生产边界](../fourth-intake/module-logic.md#agent-reach-与小红书搜索) · [前端状态](/Volumes/Data/AAIE_CRM/main/assets/agent-reach.js:163) | 对照生产允许的提供器、关键词计划、运行回执、跨日限额和部分结果；排程用测试时钟，真实查询另经获准外部通道。 |
| E09 | 运行配置、签章素材、健康与日志的真实读回 | 已验证的模拟 | [系统健康](/Volumes/Data/AAIE_CRM/main/app.py:83923) · [系统日志](/Volumes/Data/AAIE_CRM/main/app.py:84032) · [设置口径](../fourth-intake/module-logic.md#系统设置与服务健康) | 用隔离配置核对保存、服务读取、重载边界、签章版本、心跳和外部入口分别失败。历史已发合同保持其绑定权威。 |
| E10 | Hourly/Daily 和 SAFEBOX 检查的隔离执行证据 | 已验证的模拟 | [快照和 SAFEBOX 路由](/Volumes/Data/AAIE_CRM/main/app.py:28190) · [V2 预检](/Volumes/Data/AAIE_CRM/main/tools/system_restore_point.py:503) | 只在隔离小样重跑停调度、时区、目录范围、SQLite 完整性、缺 manifest、dry-run 与前置保护点检查。按既定口径保持执行锁定。 |

## F · 待核实、已停用和运行边界

| 编号 | 功能或决策 | 当前状态 | 生产依据 | 处理与验收 |
| --- | --- | --- | --- | --- |
| F01 | 独立数据报表中心 `/reports` | 待核实 | [菜单与模块登记](/Volumes/Data/AAIE_CRM/main/database.py:2565) · [权限映射](/Volumes/Data/AAIE_CRM/main/app.py:28392) | 静态只见模块和权限，未找到独立业务处理器。工作台指标、学校方案报告、财务查询分别验收。独立中心需在隔离环境复核路由或确认是新需求。 |
| F02 | 生产功能开关、试点和账号授权实际取值 | 待核实 | [Workflow V2 切换](/Volumes/Data/AAIE_CRM/main/workflow_cutover.py:12) · [业务变更开关](/Volumes/Data/AAIE_CRM/main/business_changes/runtime.py:4) · [Case 权限](/Volumes/Data/AAIE_CRM/main/student_case_permissions.py:107) | 测试收据列出读模式、移转/升学能力、业务同步、模板、试点与机构阶段。测试记录明确 `WORKFLOW_V2_CUTOVER_STATE`、`business_change_sync_v1`、`STUDENT_CASES_READ_ENABLED`、`TRANSFER_CASES_WRITE_ENABLED`、`PROGRESSION_CASES_WRITE_ENABLED` 和 `CASE_COMPLETION_ENABLED` 的取值。生产实值需要单独核实。 [Case 开关定义](/Volumes/Data/AAIE_CRM/main/student_case_feature_flags.py:9) |
| F03 | 旧 External Intake、旧内容入口、废弃数据来源 | 待核实 | [第 4 批内容入口口径](../fourth-intake/module-logic.md#手机原型与待确认口径) · [既有整链方案](../integration-acceptance/plan.md) | 已知停用入口保留锁定或引导。其余兼容路由核对实际入口、账号和开关后归类，默认沿当前已批准的范围。 |
| F04 | 历史 ZIP 下载/清理与实际恢复、Locked Restore V2 执行 | 未实现，沿用已确认范围 | [历史及新路由](/Volumes/Data/AAIE_CRM/main/app.py:28190) · [锁定状态](/Volumes/Data/AAIE_CRM/main/tools/system_restore_point.py:14) · [执行处理器](/Volumes/Data/AAIE_CRM/main/tools/system_restore_point.py:577) | 源码登记和页面锁定各自记录。当前项目保留预检、保护点与执行锁定；如需扩大范围另行审批。 |
| F05 | 独立校区主档、校区专属费用与名额管理 | 未实现，沿用已确认范围 | [校区及费用边界](../fourth-intake/module-logic.md#费用来源与实际下游) | 现行原型按已有校区资料展示归属。独立主档属于新增设计；除非证据表明费用确属校区，继续按全校适用范围展示。 |

## 分批推进和验收

| 批次 | 建议范围 | 必须通过的场景 | 进入下一批的条件 |
| --- | --- | --- | --- |
| 补齐 1 · 学生案件和归属 | A01–A14，先做建案、授权、来源绑定、附件和付款前置，再做案件生命周期 | 许安然以同一学生档案演练旧轮接管、拒绝有事实的首轮、转学/升学各建新案、分支换校、错附件拦截和旧学籍追溯。 | 新、旧轮的学生号、合同、附件、录取和付款各自正确。保留 `6873902` 已通过的整链和同名附件用例。 |
| 补齐 2 · 签证与家长采集 | B01–B08 | 一名学生的 500 与一名监护人的 590，完整走公开收集、申请人授权、员工审核、正式递交、S56 及结果。 | 500/590 不串人，临时链接生命周期可追。决定日、补件、结果与看板读回一致，建案不产生不适用收费。 |
| 补齐 3 · 佣金、合同与结算 | C01–C13 | 使用现有林雨桐链路加不同州/代理的虚构样本，测试同币退款、年度/语言防重、批量账单差额、归档失败重试及旧模板快照。 | 正式收据与账目信息相符。机构票据、原件、认领与到账可追。对未启用的生产通道只标模拟或待核实。 |
| 补齐 4 · 学校方案、高教和运营数据 | D01–D09 | 同一学校更新回滚前后回读历史方案；两个查看人权限不同；高教多段与分成；住宿接机附件按本轮回查。 | 历史快照、原件和正式发布能区分。学校/课程/年份取值有证据。成功批次范围可复核。 |
| 补齐 5 · 外部验证和系统运营 | E01–E10；能先跑的隔离验证可跟随前批 | 双账号越权拦截、测试 OAuth、NAS 原件与权限、队列失败重试、真实浏览器刷新读回、快照完整性和执行锁定。 | 可安全测试的外部回执均标明证据；需新授权或正式运行才能验证的单列。 |
| 决策项 · 入口核实及范围外功能 | F01–F05，和上述批次分开确认 | 静态证据不足用隔离环境补证据。仅当用户再确认后才新增业务范围。 | 找到实际入口、确定开关及覆盖方式后才计入实施。 |

### 每批共同验收标准

1. **保持同一组主档案与可复现输入。** 沿用林雨桐整链、许安然转学及学校 `S-DEMO-41`；新增虚构申请人与账单用于隔离边界。每条用例记录角色、开关、学生和轮次、业务编号、原始凭证以及保存、退出再进入后的读回结果。
2. **分开记录三层证据。** 桌面、手机和适用的家长端运行目录版与离线版。生产业务的权限、字段、校验、事务和结果可用隔离服务或相同虚构数据库与原型比对。外网、微信、真实发送、NAS 与主机恢复按已授权测试环境另列，纯源码推导明确标注。
3. **每批交付可点击原型、更新的统一功能覆盖表及浏览器验收。** 每条验收记录说明修改后有哪些值、链接和历史可以读回。越权写入、串对象或轮次、重复收费、原始凭证丢失、用模拟成功掩盖失败均阻止该用例通过。逐批确认再实施。

建议先确认**补齐 1**。补齐 2 的独立签证信息采集以前暂缓，本方案将它作为单独确认点。生产部署、测试环境外部通道、真实恢复和其他决策项均保留各自授权。

依据：[整链覆盖](../integration-acceptance/coverage.md) · [首次申请](../first-intake/coverage.md) · [入学及后续](../second-intake/coverage.md) · [财务与合同](../third-intake/coverage.md) · [学校、内容及运营](../fourth-intake/coverage.md)。

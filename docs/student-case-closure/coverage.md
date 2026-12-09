# 补齐第 1 批 · 学生案件和归属

本表对应 A01–A14 已确认范围。原型基线为 `6873902d3502bc791daa85e57cab725e95196018`，生产规则按 `cdac0fa171a32518d044eed76061da2eb7150cf4` 只读核对。每项验收在原型浏览器会话内执行。详细步骤、回读结果及外部边界见 [浏览器验收](browser-acceptance.md) 和 [剩余功能清单](../coverage-roadmap/gaps-and-acceptance.md)。

| 编号 | 生产入口及依据 | 原型操作、权限和回读 | 证据组 |
| --- | --- | --- | --- |
| A01 | [转学创建](/Volumes/Data/AAIE_CRM/main/student_lifecycle/transfer_v2_service.py:246) | 在学生档案发起。负责顾问、经理或管理员建立案件。空白首轮方可被接管。原学生号保留，旧首轮关闭并保留指针。已有正式事实、活动案件及重复创建均受限。 | 转学建案、案件通用 |
| A02 | [来源选择和消费](/Volumes/Data/AAIE_CRM/main/student_lifecycle/transfer_source_authority.py:286) · [可签校验](/Volumes/Data/AAIE_CRM/main/student_lifecycle/transfer_contract_authority.py:43) | 有权员工核对已提交报名或在读与普通申请来源。选定合同保持学生及来源一致。归档前尚未绑定转学轮次，建案消费该份合同并只登记本轮一笔服务应收。当前学校可留待核证。 | 转学建案、案件通用 |
| A03 | [转学分支与附件入口](/Volumes/Data/AAIE_CRM/main/app.py:28007) | 在转学案件的目标学校分支登记状态及证据，核对有效和签回。替换后保留原件和历史。普通文件审核不能替代分支审核，错分支及只读账号无法写入。 | 转学办理 |
| A04 | [转学付款及凭证](/Volumes/Data/AAIE_CRM/main/app.py:28028) | 付款要求对应当前接受的分支，可改金额、登记或重核、替换和解绑凭证。部分付款不能完成相关 CoE 门槛。凭证解绑后重新判断资格，旧证据仍能追查。学校付款与本地服务应收分别读回。 | 转学办理 |
| A05 | [安排和证据](/Volumes/Data/AAIE_CRM/main/app.py:28034) | 监护、住宿、OSHC 与签证安排录入沿用、更新、待核对或不适用，保存核对依据及相应权威证据。旧证据独立保留。 | 转学办理 |
| A06 | [完成及生命周期](/Volumes/Data/AAIE_CRM/main/app.py:28041) | 从案件按状态暂停、恢复、完成、撤销完成、失败、取消或归档。要求明确确认或填写原因的动作分别校验。历史展示操作人；结案后保留案件及原轮证据。 | 转学办理、案件通用 |
| A07 | [分派入口](/Volumes/Data/AAIE_CRM/main/app.py:28042) · [分派权限](/Volumes/Data/AAIE_CRM/main/student_case_permissions.py:195) | 有分派权限的员工管理负责人、协作和观察，重复分派受限。负责人从同案列表和待办来源读取，重新分派不覆盖既有操作人。观察人不能执行专用审核。 | 转学办理 |
| A08 | [升学创建与激活](/Volumes/Data/AAIE_CRM/main/progression_case_service.py:172) · [合同门槛](/Volumes/Data/AAIE_CRM/main/student_lifecycle/progression_contract_gate.py:69) | 在学生档案建立正式升学或独立草稿。校内升学按来源合同和确认状态核对。可取消未启用草稿；高教升学按相应分支处理。已有正式事实的活动轮次阻断，新轮建立后从旧轮链接只读。 | 升学办理 |
| A09 | [升学工作区](/Volumes/Data/AAIE_CRM/main/app.py:27994) · [完成条件](/Volumes/Data/AAIE_CRM/main/progression_completion_readiness.py:54) | 按阶段核对成绩单、必需材料、路径及学校。每个最终目标分别有录取、签回、学费付款或无需付款及 CoE。当前证据及保单参与完成核对。撤销最终目标后即时重算，历史材料保持原归属。 | 升学办理 |
| A10 | [学籍更正](/Volumes/Data/AAIE_CRM/main/student_lifecycle/enrolment.py:908) · [切换冲正](/Volumes/Data/AAIE_CRM/main/student_lifecycle/enrolment.py:439) | 在入学或本轮 Case 入口核对当前学籍及转换。未来日期拦截，生效后历史记录可读。冲正恢复原来的当前及待入读关系，保留操作依据。 | 案件通用 |
| A11 | [终止及重开](/Volumes/Data/AAIE_CRM/main/app.py:55593) · [业务阶段](/Volumes/Data/AAIE_CRM/main/workflow_facts.py) | 负责顾问、经理或管理员提交终止原因。旧轮未完成的家长和签署链接失效，待审核批次可取消。重新建档生成新链接和新轮次，旧合同仍可读。来源提醒按轮次判断。 | 案件通用 |
| A12 | [上传暂存](/Volumes/Data/AAIE_CRM/main/business_changes/upload_staging.py:15) · [原件预览](/Volumes/Data/AAIE_CRM/main/app.py:72225) | 文件审核按学生、轮次和业务权限确认。支持普通文件和 ZIP 成员。两个同名成员按各自 ID 和文件内容保存，终止旧轮后拒绝确认，取消不落业务记录。 | 案件通用、文件审核回归 |
| A13 | [Offer 分类](/Volumes/Data/AAIE_CRM/main/offer_acceptance.py:353) · [递交及撤回](/Volumes/Data/AAIE_CRM/main/workflow_application_service.py:314) | 普通轮登记 PDF、原件校名和课程。遇到同名或不明时保留待分类，人工确认学校及依据后才可接受。原件可读。有已记录结果的公立递交不能走无结果撤回。 | 案件通用、录取规则回归 |
| A14 | [CoE 课程确认](/Volumes/Data/AAIE_CRM/main/app.py:62298) · [费用来源权限](/Volumes/Data/AAIE_CRM/main/app.py:28978) | 在同轮最终录取下，持相关权限才可从当前 CoE 原件确认课程、分项及 AUD 学费。主课用于同轮确认学费。新原件须重新确认，同号旧原件和历史确认金额留在旧版。 | 案件通用、财务来源回归 |

生产源码定义了 `STUDENT_CASES_READ_ENABLED`、`TRANSFER_CASES_WRITE_ENABLED`、`PROGRESSION_CASES_WRITE_ENABLED`、`EXTERNAL_TRANSFER_AUTO_CREATE_ENABLED` 和 `CASE_COMPLETION_ENABLED`。原型演示员工读取、转学和升学写入及完成，以人工创建/接管为路径。生产开关实值、外部自动建案及上述事务的生产运行结果属于另行核对范围。 [生产开关定义](/Volumes/Data/AAIE_CRM/main/student_case_feature_flags.py:9)

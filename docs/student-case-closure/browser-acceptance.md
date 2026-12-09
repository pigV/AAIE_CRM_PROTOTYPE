# 学生案件和归属 · 浏览器验收

2026 年 12 月 10 日（墨尔本）。以原型 `6873902d3502bc791daa85e57cab725e95196018` 和生产源码 `cdac0fa171a32518d044eed76061da2eb7150cf4` 为依据，使用独立 Chrome 158 会话验收目录版 `index.html`、可离线打开的 `crm-redesign-demo.html`、手机和适用的家长端。权限通过原型账号切换，用例组之间重新载入虚构数据，同一用例从建案到回读始终沿用相同 ID。

案件通用 18 项、转学办理 10 项、升学办理 26 项浏览器检查均通过，按两种交付版本的执行次数统计。另通过 28 项前四批整链回归。四组结果均无浏览器运行时异常。

| 验收组 | 档案与操作 | 结果及回读 | 证据 |
| --- | --- | --- | --- |
| A01–A02 转学建案 | 宋清越 `D-TR-TAKEOVER`；从 `PF-D-TR-TAKEOVER` 生成合同，家长模拟校验、签名并归档，员工再建案。用梁沐言 `D-TR-BLOCKED`、周翊宁 `D-TR-NOFEE` 和财务账号验证拦截。 | 合同 `CON-D-TR-TAKEOVER-TRANSFER-1` 只绑定第 2 轮，空白第 1 轮关闭并可回查。服务费 `FEE-0001` 为 AUD 2,400，未登记实收；重复建案不再收费。当前学籍选择留待核证时保持未确认。 | [案件通用记录](browser-results.json) · [转学建案脚本](../../qa/student-case-intake-browser.cjs) |
| A03–A07 转学办理 | 宋清越第 2 轮；两校分支上传、核对、换版和改选。对接受分支用部分和全额凭证、解绑再核对，演练四类安排、状态变化及人员分派。 | 新分支重新核对付款，旧凭证和旧 Offer 原件可追。部分付款或解绑后 CoE 入口收紧。每版保留 38 条案件历史事件。负责人变更后，案件列表和来源提醒显示新负责人，历史保留原操作人。 | [转学浏览器记录](transfer-browser-results.json) |
| A08–A09 升学办理 | 陈沐阳 `D2026007` 第 2 轮，Northbank Secondary College 和 Hawthorn Grammar。使用本地虚构校内升学合同，先按家长已签状态核对，再通过模拟合同状态服务保存签章完成。另用 `D2026003` 和 `D-TR-BLOCKED` 验证冲突。 | 缺已签章权威合同的草稿不能激活。两校同名附件的业务 ID 独立。缺第二校 CoE 时阻断完成，撤销目标重算，恢复目标并补齐后可完成。结案再办生成第 3 轮，第 2 轮仍可只读。无升学模块权限的财务账号不能在录取页读取该案资料。 | [升学目录版](progression-browser-directory.json) · [升学离线版](progression-browser-standalone.json) |
| A10 学籍 | 许安然 `D2026003` 第 1 轮；更正当前学校、安排未来切换、取消、更改日期、执行后冲正。 | 未到期切换被拒，生效和冲正后的当前学籍可回读，历史包含依据与操作人。 | [案件通用记录](browser-results.json) |
| A11 旧轮终止与重开 | `D-TR-BLOCKED` 第 1 轮有虚构家长链接、待签合同和已暂存的文件。在档案终止第 1 轮，再从同一学生开新轮。 | 原家长链接和合同签署链接均失效；旧待审文件确认失败，可取消。旧合同仍在历史里，新轮有独立家长链接。 | [案件通用记录](browser-results.json) |
| A12 同名 ZIP 原件 | 周子涵 `D2026002` 第 1 轮，在文件中心选择并确认一个包含 `left/Receipt.pdf`、`right/Receipt.pdf` 的测试 ZIP。 | 展开文件均保留各自档案 ID、原始路径和内容。浏览器读取两个原件分别得到 `first-bytes` 与 `second-bytes`。 | [案件通用记录](browser-results.json) |
| A13 Offer 归属与撤回 | 周子涵第 1 轮；上传两校重名 Offer 后先尝试无关学校，再用证据确认 Box Hill 学校记录。用同轮的公校整组提交和已有结果验证撤回。 | 待核对的 Offer 无最终归属，错校拒绝，记录人工依据才可接受。已有校方结果的整组递交不能被撤回。 | [案件通用记录](browser-results.json) |
| A14 CoE 同号换版 | 周子涵第 1 轮；同一最终录取上传 `original-coe.pdf`、`replacement-coe.pdf`，使用同号 `COE-CASE-SAME`。分开确认第一版主课 AUD 20,000 和语言课 AUD 3,100，新版主课 AUD 21,000。 | 新旧原件有独立附件 ID。旧版保留两条课程，新版需重新确认；当前确认学费回读为 AUD 21,000。 | [案件通用记录](browser-results.json) |
| 前四批主链回归 | 同一组虚构家长和学生，重新走建档、签约、文件、收费退款、签证、佣金、开票核销、工作台和权限。 | 目录和离线版各通过 14 条原整链场景，包含 390 px 手机回读。 | [整链回归记录](integration-regression-browser.json) |

[转学桌面](transfer-desktop.png) · [转学手机](transfer-mobile.png) · [升学双目标桌面](progression-desktop.png)

## 可复跑命令

先执行 `node qa/build-standalone.cjs`，启动 `python3 qa/preview-server.py` 和专用本机 Chrome 调试会话。下例端口适用于本次配置，升学脚本使用已有的预览标签页。四组脚本均以出现运行时异常为失败条件。

```sh
CDP_PORT=9257 node qa/student-case-closure-browser.cjs
CRM_CASE_QA_CDP=http://127.0.0.1:9257 node qa/student-case-intake-browser.cjs
CRM_CASE_QA_CDP=http://127.0.0.1:9257 node qa/student-case-transfer-browser.cjs
PROGRESSION_CDP_URL=http://127.0.0.1:9246 node qa/student-case-progression-browser.cjs
PROGRESSION_CDP_URL=http://127.0.0.1:9246 PROGRESSION_ARTIFACT=crm-redesign-demo.html node qa/student-case-progression-browser.cjs
```

Node 专项为 `qa/student-case-intake.cjs`、`qa/student-case-transfer.cjs`、`qa/student-case-progression.cjs`。并跑首批和第 2 批规则、第三批财务及合同、第四批运营、整链文件与权限。历史 `qa/student-workbench.cjs` 在基线已有加载缺失，VM 没有载入定义 `opHasModule` 的脚本。本次工作台回归采用浏览器整链。

## 模拟及待核实

- 家长身份、签章归档、合同 PDF、费用规则及员工授权均使用测试配置。测试检查同一合同和同轮业务结果。实际微信、签章服务、真实银行到账及生产开关实值待独立核证。
- 归档文件在当前浏览器会话使用真实的测试文件字节，部分历史夹具仍只有文件名。退出浏览器会话会重置演示。生产数据库写入、并发事务、NAS 持久化与下载审计待隔离验证。
- 升学验收使用新 OSHC 证据。旧保单沿用的生产样例待专项核对。A13 的已有结果由测试夹具预置。A14 仅验同轮普通 CoE 的同号换版、主课及语言分项。 [完整条目及生产依据](coverage.md)

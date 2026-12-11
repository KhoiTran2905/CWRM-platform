import { Controller, Get } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { RULE_VERSION } from './risk-input.loader.js';
import type { RiskLevel, RuleId } from './risk.types.js';

/** Scope v0.2 Final §5/§5.3: [mã, tên, mức cơ sở thấp nhất, điều kiện]. Engine giữ logic; đây chỉ là phần mô tả. */
const RULES: [RuleId, string, RiskLevel, string][] = [
  [
    'R01',
    'Deadline đã quá hạn',
    'HIGH',
    'remainingHours < 0 và task chưa DONE.',
  ],
  [
    'R02',
    'Deadline sát và progress thấp',
    'HIGH',
    '0 <= remainingHours <= 24 và progress < 80.',
  ],
  [
    'R03',
    'Deadline gần và progress thấp',
    'MEDIUM',
    '24 < remainingHours <= 48 và progress < 50.',
  ],
  [
    'R04',
    'Blocker liên tục từ 48 giờ',
    'HIGH',
    'Khoảng liên tục có ít nhất một blocker OPEN kéo dài >= 48 giờ; không phụ thuộc task status.',
  ],
  [
    'R05',
    'Blocker liên tục 24 đến dưới 48 giờ',
    'MEDIUM',
    'Khoảng liên tục có ít nhất một blocker OPEN kéo dài từ 24 đến dưới 48 giờ; không phụ thuộc task status.',
  ],
  [
    'R06',
    'Dependency nguy cấp gần hạn',
    'HIGH',
    'Successor TO_DO còn 0–48 giờ tới deadline; có predecessor trực tiếp chưa DONE đang BLOCKED hoặc đã quá hạn.',
  ],
  [
    'R07',
    'Dependency gần hạn',
    'MEDIUM',
    'Successor TO_DO còn 0–48 giờ tới deadline; có predecessor trực tiếp chưa DONE và không thỏa R06.',
  ],
  [
    'R08',
    'Thiếu R gần hạn',
    'MEDIUM',
    'Task TO_DO hoặc IN_PROGRESS còn 0–48 giờ tới deadline; số R Accepted hiệu lực < requiredPeople. Direct Pending không tính là Accepted; task BLOCKED không xét.',
  ],
  [
    'R09',
    'Quá tải effort theo deadline',
    'MEDIUM',
    'Workload ratio của một R tại một mốc deadline > 100% đến 125% là MEDIUM; > 125% là HIGH. Không boost.',
  ],
  [
    'R10',
    'Chờ Review lâu hoặc gần hạn',
    'MEDIUM',
    'Task REVIEW và còn 0–24 giờ tới deadline, hoặc đã ở đợt REVIEW hiện tại >= 48 giờ.',
  ],
  [
    'R11',
    'Milestone trễ công việc',
    'HIGH',
    'Milestone đã quá hạn và còn ít nhất một task chưa DONE.',
  ],
  [
    'R12',
    'Milestone gần hạn',
    'MEDIUM',
    'Milestone còn 0–48 giờ tới hạn và còn ít nhất một task chưa DONE.',
  ],
  [
    'R13',
    'Thiếu hoạt động thực hiện',
    'MEDIUM',
    'Task IN_PROGRESS không có hoạt động thực hiện hợp lệ >= 72 giờ liên tục trong đợt IN_PROGRESS hiện tại. Không boost.',
  ],
];

/** Quyền AUTHENTICATED: guard JWT toàn cục là đủ, danh mục không chứa dữ liệu workspace. */
@ApiTags('Risk')
@ApiBearerAuth()
@Controller('risk-rules')
export class RiskRuleController {
  @Get()
  @ApiOperation({ operationId: 'listRiskRules' })
  @ApiOkResponse({ description: 'RiskRuleCatalog' })
  list() {
    return {
      ruleVersion: RULE_VERSION,
      rules: RULES.map(([ruleId, name, baseLevel, condition]) => ({
        ruleId,
        name,
        baseLevel,
        boostable:
          baseLevel === 'MEDIUM' && ruleId !== 'R09' && ruleId !== 'R13',
        condition,
        ruleVersion: RULE_VERSION,
      })),
    };
  }
}

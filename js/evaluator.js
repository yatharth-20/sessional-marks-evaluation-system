/**
 * Sessional Marks Evaluation, Dynamic Grade Thresholding (Sequential Comparison),
 * Bonus Calculator, and Automated Grade Predictor engine.
 */
(function (root) {
  'use strict';

  const MAX_BONUS = 5;

  const DEFAULT_THRESHOLDS = [
    { grade: 10, minMarks: 87, label: 'O (Outstanding)' },
    { grade: 9, minMarks: 75, label: 'A+ (Excellent)' },
    { grade: 8, minMarks: 65, label: 'A (Very Good)' },
    { grade: 7, minMarks: 55, label: 'B+ (Good)' },
    { grade: 6, minMarks: 45, label: 'B (Above Average)' },
    { grade: 5, minMarks: 35, label: 'C (Pass)' },
    { grade: 'F', minMarks: 0, label: 'F (Fail)' }
  ];

  function round2(num) {
    return Math.round((Number(num) + Number.EPSILON) * 100) / 100;
  }

  /**
   * Sequential threshold comparison to resolve grade for a score.
   */
  function getGrade(marks, thresholds = DEFAULT_THRESHOLDS) {
    const score = round2(marks);
    for (let i = 0; i < thresholds.length; i++) {
      if (score >= thresholds[i].minMarks) {
        return thresholds[i].grade;
      }
    }
    return 'F';
  }

  function getGradeLabel(grade, thresholds = DEFAULT_THRESHOLDS) {
    const found = thresholds.find(t => String(t.grade) === String(grade));
    return found ? found.label : String(grade);
  }

  /**
   * Dynamic sequential comparison algorithm that calculates the exact gap
   * from a score to the next higher grade threshold.
   */
  function findNextThreshold(score, thresholds = DEFAULT_THRESHOLDS) {
    const s = round2(score);
    // Thresholds are ordered descending (87 -> 75 -> ... -> 35 -> 0).
    // Walk from lowest non-F threshold upwards to find the nearest threshold strictly above s.
    for (let i = thresholds.length - 1; i >= 0; i--) {
      if (thresholds[i].minMarks > s) {
        return {
          targetGrade: thresholds[i].grade,
          targetLabel: thresholds[i].label,
          thresholdMarks: thresholds[i].minMarks,
          gap: round2(thresholds[i].minMarks - s)
        };
      }
    }
    return null; // Already at highest grade (10)
  }

  /**
   * Evaluate attendance-weighted sessional marks, dynamic upgrade bonus,
   * and grade predictor recommendations.
   */
  function evaluateSessional(attendance, assignments, currentMarks, thresholds = DEFAULT_THRESHOLDS) {
    const att = Math.max(0, Math.min(100, Number(attendance) || 0));
    const asg = Math.max(0, Math.min(5, Number(assignments) || 0));
    const cur = Math.max(0, Math.min(75, Number(currentMarks) || 0));

    const attendanceMarks = round2((att / 100) * 10);
    const assignmentMarks = round2((asg / 5) * 10);
    const initialSessional = round2(attendanceMarks + assignmentMarks);
    const subjectAndSessional = round2(cur + initialSessional);

    const currentGrade = getGrade(subjectAndSessional, thresholds);
    const baseNext = findNextThreshold(subjectAndSessional, thresholds);

    let upgradeBonus = 0;
    let newGrade = currentGrade;
    let wasUpgraded = false;
    let upgradeReason = '';

    // Dynamic sequential comparison for upgrade bonus:
    // Passing students (currentGrade !== 'F') within MAX_BONUS (5 marks) of the next grade receive exact gap bonus.
    if (currentGrade !== 'F') {
      const passingThresholds = thresholds.filter(t => t.grade !== 'F');
      const currentIdx = passingThresholds.findIndex(t => t.grade === currentGrade);
      for (let i = currentIdx - 1; i >= 0; i--) {
        const requiredMarks = passingThresholds[i].minMarks;
        const diff = round2(requiredMarks - subjectAndSessional);
        if (diff > 0 && diff <= MAX_BONUS) {
          upgradeBonus = diff;
          newGrade = passingThresholds[i].grade;
          wasUpgraded = true;
          upgradeReason = `Within ${diff.toFixed(2)} marks of Grade ${newGrade} (threshold ${requiredMarks}); applied +${diff.toFixed(2)} upgrade bonus.`;
          break;
        }
      }
      if (!wasUpgraded) {
        if (currentGrade === 10) {
          upgradeReason = 'Already at top Grade 10; no upgrade bonus needed.';
        } else if (baseNext) {
          upgradeReason = `Needs ${baseNext.gap.toFixed(2)} marks to reach Grade ${baseNext.targetGrade} (exceeds max ${MAX_BONUS}-mark bonus window).`;
        }
      }
    } else if (baseNext) {
      upgradeReason = `Base score (${subjectAndSessional.toFixed(2)}) is below passing threshold (${baseNext.thresholdMarks}); upgrade bonus applies only to passing grades.`;
    }

    const totalSessional = round2(initialSessional + upgradeBonus);
    const totalWithSessional = round2(Math.min(100, cur + totalSessional));
    const finalNext = findNextThreshold(totalWithSessional, thresholds);

    // Grade Predictor: actionable what-if analysis
    const remainingAttendanceMarks = round2(10 - attendanceMarks);
    const remainingAssignmentMarks = round2(10 - assignmentMarks);
    const maxSessionalGain = round2(remainingAttendanceMarks + remainingAssignmentMarks);

    let predictorMessage = '';
    if (!finalNext) {
      predictorMessage = 'Maximum Grade 10 achieved.';
    } else {
      const gapAfterBonus = finalNext.gap;
      const effectiveGapWithBonus = newGrade !== 'F' ? Math.max(0, round2(gapAfterBonus - MAX_BONUS)) : gapAfterBonus;
      const hints = [];

      if (remainingAssignmentMarks > 0 && gapAfterBonus <= remainingAssignmentMarks) {
        const neededAsg = Math.ceil(gapAfterBonus / 2);
        hints.push(`submit ${neededAsg} more assignment${neededAsg > 1 ? 's' : ''} (+${(neededAsg * 2).toFixed(1)} marks)`);
      }
      if (remainingAttendanceMarks > 0 && gapAfterBonus <= remainingAttendanceMarks) {
        const neededAtt = Math.ceil(gapAfterBonus * 10);
        hints.push(`raise attendance by +${neededAtt}%`);
      }
      if (hints.length === 0 && maxSessionalGain >= gapAfterBonus) {
        hints.push(`improve both attendance and assignments (up to +${maxSessionalGain.toFixed(2)} sessional marks available)`);
      }

      if (hints.length > 0) {
        predictorMessage = `${gapAfterBonus.toFixed(2)} marks needed for Grade ${finalNext.targetGrade} (${finalNext.thresholdMarks}): ${hints.join(' or ')}.`;
      } else if (newGrade !== 'F' && effectiveGapWithBonus > 0 && effectiveGapWithBonus < gapAfterBonus) {
        predictorMessage = `${gapAfterBonus.toFixed(2)} marks to Grade ${finalNext.targetGrade} (${finalNext.thresholdMarks}), or +${effectiveGapWithBonus.toFixed(2)} base marks to enter the 5-mark bonus zone.`;
      } else {
        predictorMessage = `${gapAfterBonus.toFixed(2)} additional marks required to reach Grade ${finalNext.targetGrade} (${finalNext.thresholdMarks}).`;
      }
    }

    return {
      attendance: att,
      assignments: asg,
      currentMarks: cur,
      attendanceMarks: attendanceMarks.toFixed(2),
      assignmentMarks: assignmentMarks.toFixed(2),
      initialSessional: initialSessional.toFixed(2),
      baseTotal: subjectAndSessional.toFixed(2),
      upgradeBonus: upgradeBonus.toFixed(2),
      totalSessional: totalSessional.toFixed(2),
      totalWithSessional: totalWithSessional.toFixed(2),
      currentGrade,
      newGrade,
      currentGradeLabel: getGradeLabel(currentGrade, thresholds),
      newGradeLabel: getGradeLabel(newGrade, thresholds),
      wasUpgraded,
      upgradeReason,
      baseGapToNext: baseNext ? baseNext.gap.toFixed(2) : '0.00',
      nextTargetGrade: finalNext ? finalNext.targetGrade : null,
      nextThresholdMarks: finalNext ? finalNext.thresholdMarks : null,
      gapToNextGrade: finalNext ? finalNext.gap.toFixed(2) : '0.00',
      predictorMessage
    };
  }

  /**
   * Compute aggregate institutional metrics across an array of evaluated student records.
   */
  function summarizeBatch(students) {
    const list = Array.isArray(students) ? students : [];
    const totalStudents = list.length;
    const gradeDistribution = { 10: 0, 9: 0, 8: 0, 7: 0, 6: 0, 5: 0, F: 0 };
    const preBonusDistribution = { 10: 0, 9: 0, 8: 0, 7: 0, 6: 0, 5: 0, F: 0 };

    let totalMarksSum = 0;
    let totalAttendanceSum = 0;
    let upgradedCount = 0;
    let passCount = 0;
    let highestScore = 0;
    let lowestScore = totalStudents > 0 ? 100 : 0;
    let totalBonusAwarded = 0;

    list.forEach(s => {
      const ev = s.evaluation || evaluateSessional(s.attendance, s.assignmentsSubmitted, s.currentMarksOutOf75);
      const finalTotal = Number(ev.totalWithSessional) || 0;
      const bonus = Number(ev.upgradeBonus) || 0;
      const upgradedGrade = ev.newGrade ?? 'F';
      const prevGrade = ev.currentGrade ?? upgradedGrade;

      totalMarksSum += finalTotal;
      totalAttendanceSum += Number(s.attendance) || 0;
      totalBonusAwarded += bonus;
      if (bonus > 0 || String(prevGrade) !== String(upgradedGrade)) upgradedCount++;
      if (String(upgradedGrade) !== 'F') passCount++;
      if (finalTotal > highestScore) highestScore = finalTotal;
      if (finalTotal < lowestScore) lowestScore = finalTotal;

      if (gradeDistribution[upgradedGrade] !== undefined) gradeDistribution[upgradedGrade]++;
      if (preBonusDistribution[prevGrade] !== undefined) preBonusDistribution[prevGrade]++;
    });

    return {
      totalStudents,
      averageMarks: totalStudents > 0 ? (totalMarksSum / totalStudents).toFixed(2) : '0.00',
      averageAttendance: totalStudents > 0 ? (totalAttendanceSum / totalStudents).toFixed(1) : '0.0',
      passRate: totalStudents > 0 ? ((passCount / totalStudents) * 100).toFixed(1) : '0.0',
      passCount,
      failCount: totalStudents - passCount,
      upgradedCount,
      totalBonusAwarded: totalBonusAwarded.toFixed(2),
      highestScore: highestScore.toFixed(2),
      lowestScore: lowestScore.toFixed(2),
      gradeDistribution,
      preBonusDistribution
    };
  }

  const EvaluatorModule = {
    MAX_BONUS,
    DEFAULT_THRESHOLDS,
    round2,
    getGrade,
    getGradeLabel,
    findNextThreshold,
    evaluateSessional,
    summarizeBatch
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = EvaluatorModule;
  } else {
    root.SMES = root.SMES || {};
    root.SMES.Evaluator = EvaluatorModule;
  }
})(typeof window !== 'undefined' ? window : globalThis);

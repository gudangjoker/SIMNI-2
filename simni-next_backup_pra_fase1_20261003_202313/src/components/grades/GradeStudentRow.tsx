'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Student } from '@/types/student';

interface GradeStudentRowProps {
  index: number;
  student: Student;
  score: number | undefined;
  onScoreChange: (nisn: string, value: number) => void;
}

export const GradeStudentRow = React.memo(function GradeStudentRow({
  index,
  student,
  score,
  onScoreChange
}: GradeStudentRowProps) {
  // Local immediate input state for 0ms typing response without parent re-render lag
  const [localVal, setLocalVal] = useState<string>(score !== undefined ? String(score) : '');
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    setLocalVal(score !== undefined ? String(score) : '');
  }, [score]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setLocalVal(raw);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      const num = raw === '' ? 0 : Math.min(100, Math.max(0, parseInt(raw, 10) || 0));
      onScoreChange(student.NISN, num);
    }, 250);
  };

  return (
    <tr className="hover:bg-slate-50/50 dark:hover:bg-zinc-800/30 transition-colors">
      <td className="px-4 py-3 text-center text-slate-400 font-mono w-12">{index + 1}</td>
      <td className="px-4 py-3 font-semibold text-slate-800 dark:text-zinc-200">
        {student['Nama Lengkap']}
      </td>
      <td className="px-4 py-3 text-center w-28">
        <input
          type="number"
          min="0"
          max="100"
          value={localVal}
          onChange={handleChange}
          placeholder="0"
          className="w-20 px-3 py-1.5 text-center font-bold text-xs bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:outline-hidden transition"
        />
      </td>
    </tr>
  );
});

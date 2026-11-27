export type Role = 'admin' | 'teacher' | 'student';

export type SafeUser = {
  id: string;
  username: string;
  name: string;
  role: Role;
  college: string;
  className: string;
  studentNo: string | null;
  teacherNo: string | null;
};

export const roleLabel: Record<Role, string> = {
  admin: '校园管理员',
  teacher: '教师',
  student: '学生',
};

export function toSafeUser(user: {
  id: string;
  username: string;
  name: string;
  role: string;
  college: string;
  className: string;
  studentNo: string | null;
  teacherNo: string | null;
}): SafeUser {
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role as Role,
    college: user.college,
    className: user.className,
    studentNo: user.studentNo,
    teacherNo: user.teacherNo,
  };
}

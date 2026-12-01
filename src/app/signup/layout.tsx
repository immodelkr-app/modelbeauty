import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "회원가입 | 아임모델 라이브",
  description: "아임모델 라이브에 가입하고 뷰티의 시작을 경험하세요.",
};

export default function SignupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}

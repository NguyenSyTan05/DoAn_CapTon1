import LecturerLayout from "../../../page/giangvien/layoutGV";
import SessionToolsPage from "../../../page/giangvien/SessionToolsPage";

export default function Page() {
  return (
    <LecturerLayout>
      <SessionToolsPage tool="questions" />
    </LecturerLayout>
  );
}

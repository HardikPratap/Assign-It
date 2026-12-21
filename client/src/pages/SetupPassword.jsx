import { useEffect, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import Button from "../components/Button";
import Loading from "../components/Loading";
import { useSetupPasswordMutation } from "../redux/slices/api/authApiSlice";

const SetupPassword = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [token, setToken] = useState("");
  const [setupPassword, { isLoading }] = useSetupPasswordMutation();

  useEffect(() => {
    const setupToken = window.location.hash.startsWith("#token=")
      ? new URLSearchParams(window.location.hash.slice(1)).get("token")
      : searchParams.get("token");
    if (setupToken) {
      setToken(setupToken);
      window.history.replaceState({}, "", "/setup-password");
    }
  }, [searchParams]);

  const submit = async (event) => {
    event.preventDefault();
    if (password !== confirmPassword) {
      toast.warning("Passwords don't match");
      return;
    }
    if (password.length < 12) {
      toast.warning("Password must be at least 12 characters");
      return;
    }
    try {
      await setupPassword({
        token,
        password,
      }).unwrap();
      toast.success("Password setup completed successfully");
      navigate("/log-in");
    } catch (error) {
      toast.error(error?.data?.message || "Unable to set password");
    }
  };

  return (
    <main className='min-h-screen bg-black text-white flex items-center justify-center'>
      <form onSubmit={submit} className='w-80 flex flex-col gap-6'>
        <h1 className='text-3xl font-bold text-center'>Set your password</h1>
        <input
          placeholder='New password'
          type='password'
          name='password'
          className='w-full rounded px-3 py-2 text-black'
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <input
          placeholder='Confirm password'
          type='password'
          name='confirmPassword'
          className='w-full rounded px-3 py-2 text-black'
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
        />
        {isLoading ? <Loading /> : <Button type='submit' label='Set Password' />}
      </form>
    </main>
  );
};

export default SetupPassword;

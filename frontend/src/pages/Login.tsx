import Button from "@mui/material/Button";
import TextField from "@mui/material/TextField";
import { Controller, useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import {
  LoginSchema,
  type LoginSchemaType,
} from "../features/auth/schemas/auth.schema";
import { zodResolver } from "@hookform/resolvers/zod";
import InputAdornment from "@mui/material/InputAdornment";
import { IoEye, IoEyeOff } from "react-icons/io5";
import { useState } from "react";
import { login, loginNewPassword } from "../features/auth/services/auth.service";
import { useDispatch } from "react-redux";
import { mapAuthSessionUser, setUser } from "../features/user/user.slice";
import toast from "react-hot-toast";
import {
  startLoading,
  stopLoading,
} from "../components/common/loader/loader.slice";

/** After an ADM-47 password reset the session starts once a new password is set. */
type PasswordStep = { password_change: true; challenge: string };

const COPY = {
  brand: "SULTAN X Admin",
  // Ashish row 48: the ADM-01 board wins (it follows the GDD, Notifications Security row).
  heading: "Sign in",
  signIn: "Sign in",
  roles:
    "Role-based access: Admin, Lead, Live Ops, Design, Marketing, Support, QA and Viewer (ADM-47). Players never see this site.",
  footer: "Username and password only. The password is asked again for kill switches and approvals.",
} as const;

/** Brand line (adm.css .adm-brand): SULTAN X + gold "Admin". */
const Brand = () => (
  <div className="sx-brand" aria-label={COPY.brand}>
    <b>SULTAN X</b>
    <span>Admin</span>
  </div>
);

const Login = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [loginPassEye, setLoginPassEye] = useState(false);
  const [step, setStep] = useState<PasswordStep | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  let {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginSchemaType>({
    resolver: zodResolver(LoginSchema),
    // Local `vite dev` only: a build (`import.meta.env.DEV` false) drops this
    // branch, so the default login never ships in the bundle.
    defaultValues: import.meta.env.DEV
      ? {
          username: import.meta.env.VITE_DEFAULT_ADMIN_EMAIL ?? "",
          password: import.meta.env.VITE_DEFAULT_ADMIN_PASSWORD ?? "",
        }
      : { username: "", password: "" },
  });

  const handleLogin = async (data: LoginSchemaType) => {
    dispatch(startLoading());
    const loginRes = await login(data);
    setTimeout(() => dispatch(stopLoading()), 500);

    if (loginRes && loginRes.status === 200 && loginRes.data?.password_change) {
      setNewPassword("");
      setRepeat("");
      setStep(loginRes.data as PasswordStep);
    } else if (loginRes && loginRes.status === 200) {
      signedIn(loginRes.data);
    }
  };

  const signedIn = (data: { access_token: string; data: unknown; message?: string }) => {
    dispatch(
      setUser({
        access_token: data.access_token,
        data: mapAuthSessionUser(data.data as Parameters<typeof mapAuthSessionUser>[0]),
      }),
    );
    toast.success(data.message ?? "Signed in");
    navigate("/dashboard");
  };

  const handleNewPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!step) return;
    dispatch(startLoading());
    const res = await loginNewPassword(step.challenge, newPassword);
    setTimeout(() => dispatch(stopLoading()), 500);
    if (res && res.status === 200) signedIn(res.data);
  };

  const handleLoginEye = () => {
    setLoginPassEye(!loginPassEye);
  };

  return (
    <div className="myContainer flex-1 flex justify-end items-center py-10">
      <div className="w-full max-w-md">
        {step ? (
          <form className="sx-pnl hi sx-auth-pnl flex flex-col gap-4"
            onSubmit={(event) => void handleNewPassword(event)}>
            <Brand />
            <div className="flex flex-col gap-y-2">
              <h1 className="sx-h1">Set a new password</h1>
              <p className="text-sm font-medium text-slate-600">
                Your password was reset. Choose your own to continue.
              </p>
            </div>
            <TextField fullWidth size="small" type="password" label="New password" value={newPassword}
              autoFocus helperText="At least 10 characters"
              slotProps={{ htmlInput: { autoComplete: "new-password" } }}
              onChange={(event) => setNewPassword(event.target.value)} />
            <TextField fullWidth size="small" type="password" label="Repeat new password" value={repeat}
              error={!!repeat && repeat !== newPassword}
              helperText={repeat && repeat !== newPassword ? "The passwords differ" : " "}
              slotProps={{ htmlInput: { autoComplete: "new-password" } }}
              onChange={(event) => setRepeat(event.target.value)} />
            <Button fullWidth type="submit" variant="contained"
              disabled={newPassword.length < 10 || repeat !== newPassword}>
              Save and sign in
            </Button>
            <Button fullWidth onClick={() => setStep(null)}>Back</Button>
          </form>
        ) : (
        <form
          className="sx-pnl hi sx-auth-pnl flex flex-col"
          onSubmit={handleSubmit(handleLogin)}
        >
          <Brand />
          <div className="mt-5 mb-5 flex flex-col gap-y-2">
            <h1 className="sx-h1">{COPY.heading}</h1>
            <p className="text-sm font-medium text-slate-600">{COPY.roles}</p>
          </div>

          {/* Username */}
          <div className="mb-1">
            <Controller
              name="username"
              control={control}
              render={({ field: { onChange, value, name } }) => (
                <label className="sx-fld">
                  <span>Username</span>
                  <TextField
                    type="text"
                    fullWidth
                    size="small"
                    variant="outlined"
                    slotProps={{ htmlInput: { autoComplete: "username" } }}
                    name={name}
                    value={value}
                    onChange={onChange}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {errors.username ? errors.username.message : ""}
                  </p>
                </label>
              )}
            />
          </div>

          {/* Password */}
          <div className="mb-3">
            <Controller
              name="password"
              control={control}
              render={({ field: { onChange, value, name } }) => (
                <label className="sx-fld">
                  <span>Password</span>
                  <TextField
                    fullWidth
                    size="small"
                    type={loginPassEye ? "text" : "password"}
                    variant="outlined"
                    name={name}
                    value={value}
                    onChange={onChange}
                    slotProps={{
                      htmlInput: { autoComplete: "current-password" },
                      input: {
                        endAdornment: (
                          <InputAdornment position="start">
                            <button
                              type="button"
                              aria-label={loginPassEye ? "Hide password" : "Show password"}
                              className="block p-1.5 text-lg text-[var(--accent)] cursor-pointer"
                              onClick={handleLoginEye}
                            >
                              {loginPassEye ? <IoEyeOff /> : <IoEye />}
                            </button>
                          </InputAdornment>
                        ),
                      },
                    }}
                    sx={{
                      "& .MuiOutlinedInput-root": {
                        paddingRight: 0,
                      },
                    }}
                  />
                  <p className="min-h-5 text-sm text-red-600">
                    {errors.password ? errors.password.message : ""}
                  </p>
                </label>
              )}
            />
          </div>

          <div className="mb-4">
            <Button fullWidth size="large" type="submit" variant="contained">
              {COPY.signIn}
            </Button>
          </div>
          <p className="text-sm text-slate-500">{COPY.footer}</p>

          {/* <p className="flex justify-center items-center gap-1">
            <span className="text-sm font-semibold">
              Don't have an account ?
            </span>
            <NavLink
              to="/signup"
              className="text-sm font-semibold underline text-blue-700"
            >
              Signup
            </NavLink>
          </p> */}
        </form>
        )}
      </div>
    </div>
  );
};

export default Login;

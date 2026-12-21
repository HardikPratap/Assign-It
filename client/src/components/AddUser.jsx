import { Dialog } from "@headlessui/react";
import React, { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "sonner";
import { useRegisterMutation } from "../redux/slices/api/authApiSlice";
import { useUpdateUserMutation } from "../redux/slices/api/userApiSlice";
import { setCredentials } from "../redux/slices/authSlice";
import Button from "./Button";
import Loading from "./Loading";
import ModalWrapper from "./ModalWrapper";
import Textbox from "./Textbox";


const AddUser = ({ open, setOpen, userData }) => {
  const [setupLink, setSetupLink] = useState("");
  const { user } = useSelector((state) => state.auth);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({
    defaultValues: {
      name: "",
      title: "",
      email: "",
      role: "",
    },
  });

  useEffect(() => {
    if (!open) {
      reset({
        name: "",
        title: "",
        email: "",
        role: "",
      });
      setSetupLink("");
      return;
    }

    reset(
      userData
        ? {
            name: userData.name ?? "",
            title: userData.title ?? "",
            email: userData.email ?? "",
            role: userData.role ?? "",
          }
        : {
            name: "",
            title: "",
            email: "",
            role: "",
          }
    );
  }, [open, userData, reset]);

  const dispatch = useDispatch();

  const [addNewUser, { isLoading }] = useRegisterMutation();
  const [updateUser, { isLoading: isUpdating }] = useUpdateUserMutation();

  const handleOnSubmit = async (data) => {
    try {
      if (userData) {
        const res = await updateUser({ _id: userData._id, name: data.name, title: data.title }).unwrap();
        toast.success(res?.message);
        if (userData?._id === user?._id) {
          dispatch(setCredentials({ ...res?.user }));
        }
      } else {
        const res = await addNewUser({
          ...data,
        }).unwrap();
        if (res.passwordSetupToken) {
          setSetupLink(`${window.location.origin}/setup-password#token=${encodeURIComponent(res.passwordSetupToken)}`);
          return;
        } else {
          toast.success("New User added successfully");
        }
      }

      setOpen(false);
    } catch (err) {
      // Keep setup and account errors out of the browser console.
      toast.error(err?.data?.message || err.error);
    }
  };

  return (
    <>
      <ModalWrapper open={open} setOpen={setOpen}>
        <form onSubmit={handleSubmit(handleOnSubmit)} className=''>
          <Dialog.Title
            as='h2'
            className='text-base font-bold leading-6 text-gray-400 mb-4'
          >
            {userData ? "UPDATE PROFILE" : "ADD NEW USER"}
          </Dialog.Title>
          {setupLink && (
            <div className='mb-4 rounded border border-amber-400 p-3 text-xs text-amber-700'>
              <p className='mb-2 font-semibold'>Copy and send this one-time setup link privately. It expires in 24 hours.</p>
              <a className='break-all underline' href={setupLink}>Open password setup</a>
              <button type='button' className='ml-3 underline' onClick={async () => {
                try {
                  await navigator.clipboard.writeText(setupLink);
                  toast.success('Setup link copied');
                } catch {
                  toast.error('Unable to copy. Copy the setup link manually.');
                }
              }}>Copy link</button>
              <button type='button' className='ml-3 underline' onClick={() => { setSetupLink(''); setOpen(false); }}>Dismiss</button>
            </div>
          )}
          <div className='mt-2 flex flex-col gap-6'>
            <Textbox
              placeholder='Full name'
              type='text'
              name='name'
              label='Full Name'
              className='w-full rounded'
              register={register("name", {
                required: "Full name is required!",
              })}
              error={errors.name ? errors.name.message : ""}
            />
            <Textbox
              placeholder='Title'
              type='text'
              name='title'
              label='Title'
              className='w-full rounded'
              register={register("title", {
                required: "Title is required!",
              })}
              error={errors.title ? errors.title.message : ""}
            />
            <Textbox
              placeholder='Email Address'
              type='email'
              name='email'
              label='Email Address'
              className='w-full rounded'
              register={register("email", {
                required: "Email Address is required!",
              })}
              error={errors.email ? errors.email.message : ""}
            />

            <Textbox
              placeholder='Role'
              type='text'
              name='role'
              label='Role'
              className='w-full rounded'
              register={register("role", {
                required: "User role is required!",
              })}
              error={errors.role ? errors.role.message : ""}
            />
          </div>

          {isLoading || isUpdating ? (
            <div className='py-5'>
              <Loading />
            </div>
          ) : (
            <div className='py-3 mt-4 sm:flex sm:flex-row-reverse'>
              <Button
                type='submit'
                className='bg-blue-600 px-8 text-sm font-semibold text-white hover:bg-blue-700  sm:w-auto'
                label='Submit'
              />

              <Button
                type='button'
                className='bg-white px-5 text-sm font-semibold text-gray-900 sm:w-auto'
                onClick={() => setOpen(false)}
                label='Cancel'
              />
            </div>
          )}
        </form>
      </ModalWrapper>
    </>
  );
};

export default AddUser;

--
-- PostgreSQL database dump
--

\restrict hPdsqQi3zRMfZqoISeMHmTWHWFoYMwpWfoxykd06l4EQ1UuS9N7le7gNZWuGNE5

-- Dumped from database version 19.0
-- Dumped by pg_dump version 19.0

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: access_grants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.access_grants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    medical_profile_id uuid NOT NULL,
    professional_id uuid NOT NULL,
    reason text NOT NULL,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    granted_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    CONSTRAINT access_grants_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'revoked'::character varying, 'expired'::character varying])::text[])))
);


--
-- Name: access_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.access_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    medical_profile_id uuid,
    professional_id uuid,
    access_grant_id uuid,
    action character varying(50) NOT NULL,
    outcome character varying(20) NOT NULL,
    reason text,
    accessed_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT access_logs_outcome_check CHECK (((outcome)::text = ANY ((ARRAY['success'::character varying, 'denied'::character varying, 'error'::character varying])::text[])))
);


--
-- Name: emergency_contacts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.emergency_contacts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    first_name character varying(100) NOT NULL,
    last_name character varying(100) NOT NULL,
    phone character varying(30) NOT NULL,
    relationship character varying(100),
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: invitations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invitations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email character varying(255) NOT NULL,
    role character varying(30) NOT NULL,
    token_hash text NOT NULL,
    invited_by uuid,
    expires_at timestamp with time zone NOT NULL,
    accepted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT invitations_role_check CHECK (((role)::text = ANY ((ARRAY['user'::character varying, 'professional'::character varying, 'admin'::character varying])::text[])))
);


--
-- Name: legal_representatives; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.legal_representatives (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    representative_user_id uuid NOT NULL,
    represented_user_id uuid NOT NULL,
    relationship_type character varying(30) NOT NULL,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    can_manage_profile boolean DEFAULT false NOT NULL,
    can_manage_medical_info boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT legal_representatives_check CHECK ((representative_user_id <> represented_user_id)),
    CONSTRAINT legal_representatives_relationship_type_check CHECK (((relationship_type)::text = ANY ((ARRAY['parent'::character varying, 'legal_guardian'::character varying, 'caregiver'::character varying, 'other'::character varying])::text[]))),
    CONSTRAINT legal_representatives_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'active'::character varying, 'revoked'::character varying])::text[])))
);


--
-- Name: medical_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.medical_profiles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    birth_date date,
    blood_type character varying(5),
    allergies text,
    medications text,
    medical_conditions text,
    medical_notes text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: professionals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.professionals (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    professional_number character varying(100),
    organization character varying(255),
    verification_status character varying(30) DEFAULT 'pending'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT professionals_verification_status_check CHECK (((verification_status)::text = ANY ((ARRAY['pending'::character varying, 'verified'::character varying, 'rejected'::character varying])::text[])))
);


--
-- Name: qr_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.qr_codes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    medical_profile_id uuid NOT NULL,
    token_hash text NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    first_name character varying(100) NOT NULL,
    last_name character varying(100) NOT NULL,
    email character varying(255) NOT NULL,
    password_hash text NOT NULL,
    role character varying(30) DEFAULT 'user'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT users_role_check CHECK (((role)::text = ANY ((ARRAY['user'::character varying, 'professional'::character varying, 'admin'::character varying])::text[])))
);


--
-- Name: access_grants access_grants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_grants
    ADD CONSTRAINT access_grants_pkey PRIMARY KEY (id);


--
-- Name: access_logs access_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_logs
    ADD CONSTRAINT access_logs_pkey PRIMARY KEY (id);


--
-- Name: emergency_contacts emergency_contacts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_contacts
    ADD CONSTRAINT emergency_contacts_pkey PRIMARY KEY (id);


--
-- Name: invitations invitations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invitations
    ADD CONSTRAINT invitations_pkey PRIMARY KEY (id);


--
-- Name: invitations invitations_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invitations
    ADD CONSTRAINT invitations_token_hash_key UNIQUE (token_hash);


--
-- Name: legal_representatives legal_representatives_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legal_representatives
    ADD CONSTRAINT legal_representatives_pkey PRIMARY KEY (id);


--
-- Name: legal_representatives legal_representatives_representative_user_id_represented_us_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legal_representatives
    ADD CONSTRAINT legal_representatives_representative_user_id_represented_us_key UNIQUE (representative_user_id, represented_user_id);


--
-- Name: medical_profiles medical_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.medical_profiles
    ADD CONSTRAINT medical_profiles_pkey PRIMARY KEY (id);


--
-- Name: medical_profiles medical_profiles_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.medical_profiles
    ADD CONSTRAINT medical_profiles_user_id_key UNIQUE (user_id);


--
-- Name: professionals professionals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.professionals
    ADD CONSTRAINT professionals_pkey PRIMARY KEY (id);


--
-- Name: professionals professionals_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.professionals
    ADD CONSTRAINT professionals_user_id_key UNIQUE (user_id);


--
-- Name: qr_codes qr_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qr_codes
    ADD CONSTRAINT qr_codes_pkey PRIMARY KEY (id);


--
-- Name: qr_codes qr_codes_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qr_codes
    ADD CONSTRAINT qr_codes_token_hash_key UNIQUE (token_hash);


--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: idx_access_grants_professional; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_access_grants_professional ON public.access_grants USING btree (professional_id);


--
-- Name: idx_access_grants_profile; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_access_grants_profile ON public.access_grants USING btree (medical_profile_id);


--
-- Name: idx_access_logs_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_access_logs_date ON public.access_logs USING btree (accessed_at);


--
-- Name: idx_access_logs_profile; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_access_logs_profile ON public.access_logs USING btree (medical_profile_id);


--
-- Name: idx_emergency_contacts_user_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_emergency_contacts_user_id ON public.emergency_contacts USING btree (user_id);


--
-- Name: idx_invitations_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invitations_email ON public.invitations USING btree (email);


--
-- Name: idx_professionals_verification_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_professionals_verification_status ON public.professionals USING btree (verification_status);


--
-- Name: idx_qr_profile; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_qr_profile ON public.qr_codes USING btree (medical_profile_id);


--
-- Name: idx_representatives_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_representatives_user ON public.legal_representatives USING btree (representative_user_id);


--
-- Name: idx_represented_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_represented_user ON public.legal_representatives USING btree (represented_user_id);


--
-- Name: access_grants access_grants_medical_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_grants
    ADD CONSTRAINT access_grants_medical_profile_id_fkey FOREIGN KEY (medical_profile_id) REFERENCES public.medical_profiles(id) ON DELETE CASCADE;


--
-- Name: access_grants access_grants_professional_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_grants
    ADD CONSTRAINT access_grants_professional_id_fkey FOREIGN KEY (professional_id) REFERENCES public.professionals(id) ON DELETE CASCADE;


--
-- Name: access_logs access_logs_access_grant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_logs
    ADD CONSTRAINT access_logs_access_grant_id_fkey FOREIGN KEY (access_grant_id) REFERENCES public.access_grants(id) ON DELETE SET NULL;


--
-- Name: access_logs access_logs_medical_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_logs
    ADD CONSTRAINT access_logs_medical_profile_id_fkey FOREIGN KEY (medical_profile_id) REFERENCES public.medical_profiles(id) ON DELETE SET NULL;


--
-- Name: access_logs access_logs_professional_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_logs
    ADD CONSTRAINT access_logs_professional_id_fkey FOREIGN KEY (professional_id) REFERENCES public.professionals(id) ON DELETE SET NULL;


--
-- Name: emergency_contacts fk_emergency_contact_user; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.emergency_contacts
    ADD CONSTRAINT fk_emergency_contact_user FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: medical_profiles fk_medical_profile_user; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.medical_profiles
    ADD CONSTRAINT fk_medical_profile_user FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: professionals fk_professional_user; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.professionals
    ADD CONSTRAINT fk_professional_user FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: invitations invitations_invited_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invitations
    ADD CONSTRAINT invitations_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: legal_representatives legal_representatives_representative_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legal_representatives
    ADD CONSTRAINT legal_representatives_representative_user_id_fkey FOREIGN KEY (representative_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: legal_representatives legal_representatives_represented_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.legal_representatives
    ADD CONSTRAINT legal_representatives_represented_user_id_fkey FOREIGN KEY (represented_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: qr_codes qr_codes_medical_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qr_codes
    ADD CONSTRAINT qr_codes_medical_profile_id_fkey FOREIGN KEY (medical_profile_id) REFERENCES public.medical_profiles(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

\unrestrict hPdsqQi3zRMfZqoISeMHmTWHWFoYMwpWfoxykd06l4EQ1UuS9N7le7gNZWuGNE5


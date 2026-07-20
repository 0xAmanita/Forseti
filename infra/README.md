
# Infrastructure Stack (AWS CDK Python)

## Description

This directory contains the AWS Cloud Development Kit (CDK) infrastructure project for the **Philippine Tax Invoicing & Sales Management Application**. It defines and manages cloud resources using Python infrastructure-as-code (IaC).

---

## Prerequisites for AWS CDK

Before deploying or synthesizing this CDK project, ensure you have the following installed and configured on your system:

1. **Node.js & npm**
   * AWS CDK CLI requires Node.js (v18.x or later recommended).
   * Verify installation: `node -v` and `npm -v`

2. **AWS CDK Toolkit CLI**
   * Install globally via npm:
     ```bash
     npm install -g aws-cdk
     ```
   * Verify installation: `cdk --version`

3. **Python 3**
   * Python 3.11 or later is required for running the CDK Python code.
   * Verify installation: `python3 --version` or `python --version`

4. **AWS CLI & Configured Credentials**
   * AWS CLI installed (`aws --version`).
   * Configured AWS account access keys and default region via:
     ```bash
     aws configure
     ```
     Or set environment variables (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, or `CDK_DEFAULT_ACCOUNT` / `CDK_DEFAULT_REGION`).

5. **AWS CDK Bootstrapping**
   * If this is the first time deploying a CDK stack in your AWS account and region, perform CDK bootstrapping:
     ```bash
     cdk bootstrap aws://ACCOUNT-NUMBER/REGION
     ```

---

## Setup & Virtual Environment Guide

This project is set up like a standard Python project.  The initialization
process also creates a virtualenv within this project, stored under the `.venv`
directory.  To create the virtualenv it assumes that there is a `python3`
(or `python` for Windows) executable in your path with access to the `venv`
package. If for any reason the automatic creation of the virtualenv fails,
you can create the virtualenv manually.

To manually create a virtualenv on MacOS and Linux:

```
$ python3 -m venv .venv
```

After the init process completes and the virtualenv is created, you can use the following
step to activate your virtualenv.

```
$ source .venv/bin/activate
```

If you are a Windows platform, you would activate the virtualenv like this:

```
% .venv\Scripts\activate.bat
```

Once the virtualenv is activated, you can install the required dependencies.

```
$ pip install -r requirements.txt
```

At this point you can now synthesize the CloudFormation template for this code.

```
$ cdk synth
```

To add additional dependencies, for example other CDK libraries, just add
them to your `requirements.txt` file and rerun the `python -m pip install -r requirements.txt`
command.

## Useful commands

 * `cdk ls`          list all stacks in the app
 * `cdk synth`       emits the synthesized CloudFormation template
 * `cdk deploy`      deploy this stack to your default AWS account/region
 * `cdk diff`        compare deployed stack with current state
 * `cdk docs`        open CDK documentation

Enjoy!

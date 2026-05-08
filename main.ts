
// 2 сервіси (один з ендпоінту контролера на запит добавки до ЗП, інший Cron o 01:00 щоночі) викликають shared service, який змінює суму ЗП в БД. 
// В мене завдання зробити undo добавки ЗП - повернути ЗП до дореквестного стану. Це стосується нашого кейсу, тільки в плані як я тестував своє завдання після проходження всіх змін в БД
// сервіс контролера, який змінює ЗП на вимогу зробити це "сьогодні"
`async approveRaiseRequest(
    id: number,
    user: UserWithPermissions,
  ): Promise<EmployeeRaiseRequestEntity> {
    const employeeRaiseRequest: EmployeeRaiseRequestEntity =
      await this.employeeRaiseRequestRepository.findOne({
        where: { id },
        relations: ['requestFor.office.workspace'],
      });

if (!employeeRaiseRequest)
  throw new NotFoundException(`Raise request with id ${id} not found`);

if (employeeRaiseRequest.approvedBy || employeeRaiseRequest.rejectedBy)
  throw new ConflictException('Raise request is not pending for decision');

const today: Date = dayjs().startOf('day').toDate();
const inEffectBy: Date = dayjs(employeeRaiseRequest.inEffectBy)
  .startOf('day')
  .toDate();

employeeRaiseRequest.approvedBy = { ...user };

if (inEffectBy <= today)
  await this.applyRaiseRequestSalaryChanges(employeeRaiseRequest);

return this.employeeRaiseRequestRepository.save({
  ...employeeRaiseRequest,
  approvedBy: { id: user.id },
});
  }
  }`

// Cron job о першій ночі, яка змінює ЗП "завтра"
` @Cron('0 1 * * *')
  async handleDailyRaiseRequestApplication(): Promise<void> {
    this.logger.log(
      'Starting daily employee raise request application process',
    );

const today: Date = dayjs().startOf('day').toDate();

const dueRaiseRequests: EmployeeRaiseRequestEntity[] =
  await this.employeeRaiseRequestRepository.find({
    where: {
      appliedOnEmployee: false,
      approvedBy: Not(IsNull()),
      inEffectBy: LessThanOrEqual(today),
    },
    relations: [
      'requestFor',
      'approvedBy',
      'requestFor.office',
      'requestFor.office.workspace',
    ],
  });

this.logger.log(`Found ${dueRaiseRequests.length} raise requests to apply`);

let successCount: number = 0;
let errorCount: number = 0;

for (const raiseRequest of dueRaiseRequests) {
  try {
    this.logger.log(
      `Applying raise request ${raiseRequest.id} for employee ${raiseRequest.requestFor.id}`,
    );

    await this.employeeService.applyRaiseRequestSalaryChanges(raiseRequest);

    await this.employeeRaiseRequestRepository.save({
      ...raiseRequest,
      appliedOnEmployee: true,
    });

    successCount++;

    this.logger.log(
      `Successfully applied raise request ${raiseRequest.id}`,
    );
  } catch (error) {
    errorCount++;

    this.logger.error(
      `Failed to apply raise request ${raiseRequest.id}: ${error.message}`,
      error.stack,
    );
  }
}

this.logger.log(
  `Daily raise request application completed. Success: ${successCount}, Errors: ${errorCount}`,
);
  }`

Shared service
applyRaiseRequestSalaryChanges(
    raiseRequest: EmployeeRaiseRequestEntity,
  ): Promise<EmployeeEntity> {
    if (!raiseRequest)
      throw new NotFoundException(Raise request with id ${raiseRequest.id} not found`,
      );

if (!raiseRequest.approvedBy)
  throw new ConflictException('Raise request was not approved');

const employeeToUpdate: EmployeeEntity = raiseRequest.requestFor;

if (raiseRequest.officialAmount) {
  employeeToUpdate.hiredBase += raiseRequest.officialAmount;

  if (employeeToUpdate.office.workspace.hireType === HireTypeEnum.GROSS) {
    employeeToUpdate.registeredGrossBase += raiseRequest.officialAmount;
  } else {
    employeeToUpdate.registeredNetBase += raiseRequest.officialAmount;
  }
}

if (raiseRequest.consultantAmount) {
  if (employeeToUpdate.paymentType === EmployeePaymentTypeEnum.CONSULTANT) {
    employeeToUpdate.hiredBase += raiseRequest.consultantAmount;
  }
  employeeToUpdate.registeredConsultantBase +=
    raiseRequest.consultantAmount;
}

return this.employeeRepository.save(employeeToUpdate);
  }`
